import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../common/errors/app-exception';
import { AppErrorCode } from '../../common/errors/error-codes.enum';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as fs from 'fs';
import * as path from 'path';
import { DeliveryConfig, DeliveryConfigDocument } from './schemas/delivery-config.schema';
import { DeliveryAttribution, DeliveryAttributionDocument } from './schemas/delivery-attribution.schema';
import { NoestDesk, NoestDeskDocument } from './schemas/noest-desk.schema';
import { EcomDesk, EcomDeskDocument } from './schemas/ecom-desk.schema';
import { ZrHub, ZrHubDocument } from './schemas/zr-hub.schema';
import { DhdDesk, DhdDeskDocument } from './schemas/dhd-desk.schema';
import { SaveDeliveryConfigDto, SaveAttributionsDto } from './dto/save-delivery-config.dto';
import { DeliveryCompanyRegistry } from './delivery-companies/delivery-company-registry.service';
import { DeliveryCompaniesService } from './delivery-companies.service';
import { BulkOrderResult } from './delivery-companies/interfaces/delivery-company-handler.interface';
import { Order } from '../orders/schemas/order.schema';
import { Wilaya, WilayaDocument } from '../territories/schemas/wilaya.schema';
import { Commune, CommuneDocument } from '../territories/schemas/commune.schema';
import { encryptRecord, decryptRecord } from '../../common/encryption.util';
import { fetchWithRetry } from '../../common/fetch-with-retry';
import { StoresService } from '../stores/stores.service';
import { CARRIER_ORDER_SIGNALS, isNormalizedStatus } from './delivery-status/carrier/carrier-signal';
import { DhdCommuneOption } from './delivery-companies/dhd-commune';
import { NoestCommuneOption } from './delivery-companies/noest-commune';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../../common/constants/audit-action.enum';
import { ResourceType } from '../../common/constants/resource-type.enum';

interface NoestDeskRaw {
  code: string;
  name: string;
  address: string;
  email: string;
}

interface ZrTerritoryRaw {
  id: string;
  code: number;
  name: string;
  postalCode: string;
  level: string;
  parentId: string | null;
  delivery?: { hasHomeDelivery: boolean; hasPickupPoint: boolean };
}

interface ZrHubAddress {
  street?: string;
  city?: string;
  cityTerritoryId?: string;
  district?: string;
  districtTerritoryId?: string;
  postalCode?: string;
  country?: string;
  coordinates?: { lat?: number; lng?: number };
}

interface ZrHubPhone {
  number1?: string;
  number2?: string;
  number3?: string;
}

interface ZrHubRaw {
  id: string;
  name: string;
  type: string;
  isPickupPoint: boolean;
  address: ZrHubAddress;
  openingHours?: string;
  phone: ZrHubPhone;
  createdAt?: string;
}

@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);
  private readonly zrApiBase = 'https://api.zrexpress.app/api/v1';
  private readonly noestApiBase = 'https://app.noest-dz.com';

  constructor(
    @InjectModel(DeliveryConfig.name)
    private configModel: Model<DeliveryConfigDocument>,
    @InjectModel(DeliveryAttribution.name)
    private attributionModel: Model<DeliveryAttributionDocument>,
    @InjectModel(NoestDesk.name)
    private noestDeskModel: Model<NoestDeskDocument>,
    @InjectModel(EcomDesk.name)
    private ecomDeskModel: Model<EcomDeskDocument>,
    @InjectModel(ZrHub.name)
    private zrHubModel: Model<ZrHubDocument>,
    @InjectModel(DhdDesk.name)
    private dhdDeskModel: Model<DhdDeskDocument>,
    @InjectModel(Wilaya.name)
    private wilayaModel: Model<WilayaDocument>,
    @InjectModel(Commune.name)
    private communeModel: Model<CommuneDocument>,
    private readonly deliveryCompanyRegistry: DeliveryCompanyRegistry,
    private readonly deliveryCompaniesService: DeliveryCompaniesService,
    private readonly configService: ConfigService,
    private readonly storesService: StoresService,
    private readonly auditService: AuditService,
  ) {}

  private get encryptionKey(): string {
    return this.configService.get<string>('deliveryEncryptionKey') || '';
  }

  /**
   * storeId migration shim: derives the canonical store reference for a vendor email so
   * write paths can dual-write `storeId` alongside the legacy `vendorEmail` field.
   * Returns null when the vendor has no store yet — Phase 1 backfill will populate it.
   */
  private async storeIdFor(vendorEmail: string): Promise<Types.ObjectId | null> {
    return this.storesService.resolveStoreIdByEmail(vendorEmail).catch(() => null);
  }

  /**
   * Read filter that prefers the stable `storeId` and falls back to the legacy
   * `vendorEmail`. The store↔email mapping is 1:1, so both branches select the same
   * single document; the `$or` only matters for documents written before Phase 1.
   *
   * Never use this for upsert filters — a `$or` upsert cannot derive the inserted
   * document's fields and risks E11000 against the unique `storeId` index.
   */
  private async storeFilter(vendorEmail: string): Promise<Record<string, any>> {
    const storeId = await this.storeIdFor(vendorEmail);
    return storeId ? { $or: [{ storeId }, { vendorEmail }] } : { vendorEmail };
  }

  /**
   * Read-only routing snapshot for the orders list (Orders Page Performance, Phase 1).
   *
   * Returns only what the list needs — each company's `status`/`isDefault` and the wilaya
   * attributions. Credentials are deliberately never selected, so the list cannot leak a secret.
   */
  async getOrderListRouting(vendorEmail?: string | null): Promise<{
    companies: Record<string, { status: 'enabled' | 'disabled'; isDefault: boolean }>;
    attributions: Record<string, string>;
  } | null> {
    if (!vendorEmail) return null;
    const storeFilter = await this.storeFilter(vendorEmail);
    const [config, attribution] = await Promise.all([
      this.configModel.findOne(storeFilter, { companies: 1 }).lean().exec(),
      this.attributionModel.findOne(storeFilter, { attributions: 1 }).lean().exec(),
    ]);

    const companies: Record<string, { status: 'enabled' | 'disabled'; isDefault: boolean }> = {};
    for (const [id, company] of Object.entries(config?.companies || {})) {
      companies[id] = {
        status: company?.status === 'enabled' ? 'enabled' : 'disabled',
        isDefault: company?.isDefault === true,
      };
    }

    const raw = attribution?.attributions as unknown;
    const attributions: Record<string, string> =
      raw instanceof Map
        ? Object.fromEntries(raw.entries())
        : (raw as Record<string, string>) || {};

    return { companies, attributions };
  }

  /**
   * Resolves the communes needed by a page of orders in one bounded query.
   *
   * `customer.commune` may be an ObjectId string, a legacy post code or a name, so each distinct
   * `(wilaya, commune)` pair becomes an `$or` branch scoped to that wilaya. The result set is
   * capped by the page size, never the full registry.
   */
  async getOrderListCommunes(
    pairs: Array<{ wilaya?: string | null; commune?: string | null }>,
  ): Promise<Array<{
    _id: unknown;
    wilaya_code: string;
    post_code: string;
    name: string;
    ar_name?: string | null;
    dhd_uuid?: string | null;
    noestexpress_uuid?: string | null;
  }>> {
    const branches = new Map<string, Record<string, unknown>>();
    for (const pair of pairs) {
      const wilaya = pair.wilaya ? String(pair.wilaya) : '';
      const commune = pair.commune ? String(pair.commune) : '';
      if (!wilaya || !commune) continue;
      const key = `${wilaya}\u0000${commune}`;
      if (branches.has(key)) continue;
      const matches: Record<string, unknown>[] = [
        { post_code: commune },
        { name: commune },
      ];
      if (Types.ObjectId.isValid(commune) && commune.length === 24) {
        matches.unshift({ _id: new Types.ObjectId(commune) });
      }
      branches.set(key, { wilaya_code: wilaya, $or: matches });
    }
    if (branches.size === 0) return [];

    return this.communeModel
      .find(
        { $or: [...branches.values()] },
        {
          wilaya_code: 1,
          post_code: 1,
          name: 1,
          ar_name: 1,
          dhd_uuid: 1,
          noestexpress_uuid: 1,
        },
      )
      .lean()
      .exec() as unknown as Promise<
      Array<{
        _id: unknown;
        wilaya_code: string;
        post_code: string;
        name: string;
        ar_name?: string | null;
        dhd_uuid?: string | null;
        noestexpress_uuid?: string | null;
      }>
    >;
  }

  /** The 58 wilayas, for localised display names. Small and globally cacheable. */
  async getOrderListWilayas(): Promise<
    Array<{ code: string; name: string; ar_name?: string | null }>
  > {
    return this.wilayaModel
      .find({}, { code: 1, name: 1, ar_name: 1 })
      .lean()
      .exec() as unknown as Promise<
      Array<{ code: string; name: string; ar_name?: string | null }>
    >;
  }

  /** Carrier slug → display name, for the delivery-company column. */
  async getOrderListCompanyNames(): Promise<Record<string, string>> {
    const companies = await this.deliveryCompaniesService.getAll();
    const names: Record<string, string> = {};
    for (const company of companies) {
      names[company.slug] = company.displayName || company.name || company.slug;
    }
    return names;
  }

  async resolveCompanyForWilaya(vendorEmail: string, wilayaCode: string): Promise<string | null> {
    const storeFilter = await this.storeFilter(vendorEmail);
    const [attribution, config] = await Promise.all([this.attributionModel.findOne(storeFilter).lean().exec(), this.configModel.findOne(storeFilter).lean().exec()]);

    // A disabled company is no longer offered for automatic routing. Its credentials are kept so
    // orders already assigned to it keep working, but a new order must resolve to an enabled one.
    const isEnabled = (companyId: string) => config?.companies?.[companyId]?.status === 'enabled';

    const attributed = attribution?.attributions?.[wilayaCode];
    if (attributed && isEnabled(attributed)) {
      this.logger.log(`Resolved company "${attributed}" for wilaya ${wilayaCode} from attributions`);
      return attributed;
    }
    if (attributed) {
      this.logger.warn(`Attribution "${attributed}" for wilaya ${wilayaCode} is disabled; falling back`);
    }

    this.logger.warn(`No enabled attribution found for wilaya ${wilayaCode}, attributions keys: ${Object.keys(attribution?.attributions || {}).join(',') || 'none'}`);

    if (config?.companies) {
      for (const [id, c] of Object.entries(config.companies)) {
        if (c.isDefault && c.status === 'enabled') {
          this.logger.log(`Falling back to default company: ${id}`);
          return id;
        }
      }
    }

    this.logger.warn(`No enabled default company found for vendor ${vendorEmail}`);
    return null;
  }

  /**
   * Picks the same first pickup point the vendor order dialog shows for a wilaya.
   *
   * The carrier handlers only send a stop-desk code when the order carries one, so an order
   * created without opening the edit dialog (storefront checkout, row-menu dispatch) would
   * otherwise be booked without a station. Each carrier exposes its code under a different
   * field, so the mapping is kept next to the desk models rather than in the orders module.
   */
  async resolveDefaultStopDesk(
    companyId: string | undefined,
    wilayaCode: string | undefined,
  ): Promise<string | null> {
    if (!companyId || !wilayaCode) return null;

    switch (companyId) {
      case 'noest': {
        const desk = await this.noestDeskModel.findOne({ wilayaCode }).sort({ code: 1 }).lean().exec();
        return desk?.code ?? null;
      }
      case 'ecom-delivery': {
        const desk = await this.ecomDeskModel.findOne({ wilayaCode }).sort({ nom_bureau: 1 }).lean().exec();
        return desk?.code_stopdesk ?? null;
      }
      case 'zr-express': {
        const pickupHub = await this.zrHubModel
          .findOne({ wilayaCode, isPickupPoint: { $ne: false } })
          .sort({ name: 1 })
          .lean()
          .exec();
        if (pickupHub) return pickupHub.hubId ?? null;

        // Older syncs could mark every hub non-pickup; the dialog still lists those hubs, so
        // fall back to the same first one rather than blocking the dispatch.
        const hub = await this.zrHubModel.findOne({ wilayaCode }).sort({ name: 1 }).lean().exec();
        return hub?.hubId ?? null;
      }
      case 'dhd': {
        const desk = await this.dhdDeskModel.findOne({ wilayaCode }).sort({ nom: 1 }).lean().exec();
        return desk?._id ? String(desk._id) : null;
      }
      default:
        return null;
    }
  }

  /**
   * Fails fast when an order cannot be handed to a courier, without booking anything.
   *
   * Needed because Phase 4 books the parcel *after* the dispatch claim: the claim and the stock
   * deduction have to commit together, and an external HTTP call cannot join a transaction. That
   * reordering means the "no delivery company assigned" and "no handler registered" cases would
   * otherwise be discovered only after the stock was already deducted. Checking them up front
   * keeps those two failures side-effect free, exactly as they were before.
   */
  async assertCanCreateDelivery(order: Order): Promise<void> {
    const companyId = order.deliveryCompanyId;
    if (!companyId) {
      throw new AppException(AppErrorCode.DELIVERY_COMPANY_NOT_ASSIGNED, { orderNo: order.orderNo });
    }
    const handler = this.deliveryCompanyRegistry.getHandler(companyId);
    if (!handler) {
      throw new AppException(AppErrorCode.DELIVERY_HANDLER_NOT_FOUND, { companyId });
    }
    // A handler may need to consult the platform location registry (DHD resolves the customer's
    // commune `dhd_uuid`), so the assertion is allowed to be asynchronous.
    await handler.assertDispatchable?.(order);
  }

  async createDeliveryForOrder(order: Order): Promise<{ parcelId: string }> {
    const companyId = order.deliveryCompanyId;
    if (!companyId) {
      throw new AppException(AppErrorCode.DELIVERY_COMPANY_NOT_ASSIGNED, { orderNo: order.orderNo });
    }

    const handler = this.deliveryCompanyRegistry.getHandler(companyId);
    if (!handler) {
      throw new AppException(AppErrorCode.DELIVERY_HANDLER_NOT_FOUND, { companyId });
    }

    this.logger.log(`Creating delivery for order ${order.orderNo} via ${companyId}`);
    return handler.createOrder(order);
  }

  async createBulkDeliveriesForOrders(orders: Order[]): Promise<BulkOrderResult[]> {
    const results: BulkOrderResult[] = [];

    const groups = new Map<string, Order[]>();
    for (const order of orders) {
      const companyId = order.deliveryCompanyId;
      if (!companyId) {
        results.push({ orderNo: order.orderNo, success: false, error: 'No delivery company assigned to this order' });
        continue;
      }
      if (!groups.has(companyId)) groups.set(companyId, []);
      groups.get(companyId)!.push(order);
    }

    for (const [companyId, groupOrders] of groups) {
      const handler = this.deliveryCompanyRegistry.getHandler(companyId);
      if (!handler) {
        for (const order of groupOrders) {
          results.push({ orderNo: order.orderNo, success: false, error: `No handler registered for delivery company: ${companyId}` });
        }
        continue;
      }

      if (handler.createBulkOrders) {
        this.logger.log(`Creating bulk delivery for ${groupOrders.length} orders via ${companyId}`);
        const bulkResults = await handler.createBulkOrders(groupOrders);
        results.push(...bulkResults);
      } else {
        this.logger.log(`Creating individual deliveries for ${groupOrders.length} orders via ${companyId} (no bulk endpoint)`);
        for (const order of groupOrders) {
          try {
            const { parcelId } = await handler.createOrder(order);
            results.push({ orderNo: order.orderNo, success: true, parcelId });
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Unknown error';
            results.push({ orderNo: order.orderNo, success: false, error: message });
          }
        }
      }
    }

    return results;
  }

  async syncNoestDesks(vendorEmail: string): Promise<{ inserted: number }> {
    const config = await this.configModel.findOne(await this.storeFilter(vendorEmail)).lean().exec();
    const rawCreds = config?.companies?.['noest']?.credentials || {};
    const key = this.encryptionKey;
    const creds = decryptRecord(rawCreds, key);
    const apiToken: string | undefined = creds.apiToken;

    if (!apiToken) {
      throw new AppException(AppErrorCode.DELIVERY_CREDENTIALS_NOT_CONFIGURED, { company: 'Noest' });
    }

    this.logger.log(`Fetching Noest desks from ${this.noestApiBase}/api/public/desks`);

    let response: Response;
    try {
      response = await fetchWithRetry(
        `${this.noestApiBase}/api/public/desks`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            Accept: 'application/json',
          },
          timeout: 10000,
        },
        {
          onRetry: (attempt, err) => this.logger.warn(`Noest desks API retry ${attempt}: ${err instanceof Error ? err.message : 'HTTP ' + err.status}`),
        },
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes('timed out')) {
        throw new AppException(AppErrorCode.DELIVERY_API_TIMEOUT, { company: 'Noest' });
      }
      throw new AppException(AppErrorCode.DELIVERY_API_ERROR, { company: 'Noest', message: String(err) });
    }

    if (!response.ok) {
      const text = await response.text();
      this.logger.error(`Noest desks API returned ${response.status}: ${text}`);
      throw new AppException(AppErrorCode.DELIVERY_API_ERROR, { company: 'Noest', status: response.status, text });
    }

    const raw = (await response.json()) as Record<string, NoestDeskRaw>;
    this.logger.log(`Noest API returned ${Object.keys(raw).length} raw desks, sample keys: ${Object.keys(raw).slice(0, 5).join(', ')}`);

    const desks = Object.values(raw).map((d) => {
      const match = d.code.match(/^(\d+)/);
      const wilayaCode = match ? String(parseInt(match[1], 10)) : '';
      this.logger.log(`  Desk code="${d.code}" name="${d.name}" -> wilayaCode="${wilayaCode}"`);
      return {
        code: d.code,
        name: d.name,
        address: d.address || '',
        wilayaCode,
        email: d.email || '',
      };
    });

    this.logger.log(`Extracted ${desks.length} desks from API response`);
    if (desks.length === 0) return { inserted: 0 };

    await this.noestDeskModel.deleteMany({});
    try {
      await this.noestDeskModel.insertMany(desks, { ordered: false });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code: number }).code === 11000) {
        this.logger.warn('Duplicate key(s) during insertMany (concurrent sync) — ignoring');
      } else {
        throw err;
      }
    }

    const countInDb = await this.noestDeskModel.countDocuments();
    this.logger.log(`Total NoestDesk docs in DB after sync: ${countInDb}`);

    return { inserted: desks.length };
  }

  async getNoestDesks(wilayaCode?: string): Promise<NoestDesk[]> {
    const total = await this.noestDeskModel.countDocuments();
    this.logger.log(`getNoestDesks called with wilayaCode="${wilayaCode ?? '(none)'}", total docs in collection: ${total}`);

    const filter = wilayaCode ? { wilayaCode } : {};
    const results = await this.noestDeskModel.find(filter).sort({ code: 1 }).lean().exec();
    this.logger.log(`getNoestDesks returning ${results.length} desks${wilayaCode ? ` for wilaya ${wilayaCode}` : ''}`);

    if (wilayaCode && results.length === 0) {
      const distinctWilayas = await this.noestDeskModel.distinct('wilayaCode');
      this.logger.log(`Distinct wilayaCodes in collection: [${distinctWilayas.join(', ')}]`);
    }

    return results;
  }

  async getEcomDesks(wilayaCode?: string): Promise<EcomDesk[]> {
    const filter = wilayaCode ? { wilayaCode } : {};
    return this.ecomDeskModel.find(filter).sort({ nom_bureau: 1 }).lean().exec();
  }

  async syncEcomDesks(vendorEmail: string): Promise<{ inserted: number }> {
    const config = await this.configModel.findOne(await this.storeFilter(vendorEmail)).lean().exec();
    const rawCreds = config?.companies?.['ecom-delivery']?.credentials || {};
    const key = this.encryptionKey;
    const creds = decryptRecord(rawCreds, key);
    const apiKey: string | undefined = creds.key;
    const apiToken: string | undefined = creds.token;

    if (!apiKey || !apiToken) {
      throw new AppException(AppErrorCode.DELIVERY_CREDENTIALS_NOT_CONFIGURED, { company: 'Ecom' });
    }

    this.logger.log('Syncing Ecom Delivery stop desks from API');

    let response: Response;
    try {
      response = await fetchWithRetry(
        'https://ecom-dz.com/api_v2/bureaux',
        {
          method: 'GET',
          headers: {
            'X-API-Key': apiKey,
            'X-API-Token': apiToken,
            Accept: 'application/json',
          },
          timeout: 10000,
        },
        {
          onRetry: (attempt, err) => this.logger.warn(`Ecom desks API retry ${attempt}: ${err instanceof Error ? err.message : 'HTTP ' + err.status}`),
        },
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes('timed out')) {
        throw new AppException(AppErrorCode.DELIVERY_API_TIMEOUT, { company: 'Ecom' });
      }
      throw new AppException(AppErrorCode.DELIVERY_API_ERROR, { company: 'Ecom', message: String(err) });
    }

    if (!response.ok) {
      const text = await response.text();
      this.logger.error(`Ecom desks API returned ${response.status}: ${text}`);
      throw new AppException(AppErrorCode.DELIVERY_API_ERROR, { company: 'Ecom', status: response.status, text });
    }

    const raw = (await response.json()) as Array<Record<string, unknown>>;
    this.logger.log(`Ecom API returned ${raw.length} bureaux`);

    if (raw.length === 0) return { inserted: 0 };

    const desks = raw.map((item) => ({
      code_stopdesk: String(item.code_stopdesk || item.code || item.id || ''),
      nom_bureau: String(item.nom_bureau || item.nom || item.name || ''),
      wilayaCode: String(item.wilayaCode || item.wilaya || item.code_wilaya || ''),
      commune: String(item.commune || item.commune_name || ''),
      adresse: String(item.adresse || item.address || item.adress || ''),
      adresse_maps: String(item.adresse_maps || item.google_maps || item.maps || ''),
      tel_contact: String(item.tel_contact || item.tel || item.phone || item.telephone || ''),
      ecomId: typeof item.id === 'number' ? item.id : typeof item.ecomId === 'number' ? item.ecomId : 0,
    }));

    await this.ecomDeskModel.deleteMany({});
    try {
      await this.ecomDeskModel.insertMany(desks, { ordered: false });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code: number }).code === 11000) {
        this.logger.warn('Duplicate key(s) during Ecom desk insertMany (concurrent sync) — ignoring');
      } else {
        throw err;
      }
    }

    const countInDb = await this.ecomDeskModel.countDocuments();
    this.logger.log(`Total EcomDesk docs in DB after sync: ${countInDb}`);

    return { inserted: desks.length };
  }

  async syncZRTerritories(vendorEmail: string): Promise<{ updated: number }> {
    const config = await this.configModel.findOne(await this.storeFilter(vendorEmail)).lean().exec();
    const { apiKey, tenantId } = this.getZrCredentials(config);

    const allTerritories = await this.fetchAllZRTerritories(apiKey, tenantId);
    this.logger.log(`ZR territories sync: fetched ${allTerritories.length} territories`);

    const wilayas = allTerritories.filter((t: ZrTerritoryRaw) => t.level === 'wilaya');
    const communes = allTerritories.filter((t: ZrTerritoryRaw) => t.level === 'commune');

    let updated = 0;

    for (const w of wilayas) {
      const result = await this.wilayaModel.updateOne({ code: String(w.code) }, { $set: { zrexpress_uuid: w.id } }).exec();
      if (result.modifiedCount > 0 || result.upsertedCount > 0) updated++;
    }

    for (const c of communes) {
      const result = await this.communeModel.updateOne({ post_code: c.postalCode }, { $set: { zrexpress_uuid: c.id } }).exec();
      if (result.modifiedCount > 0 || result.upsertedCount > 0) updated++;
    }

    this.logger.log(`ZR territories sync: updated ${updated} territories (${wilayas.length} wilayas, ${communes.length} communes)`);
    return { updated };
  }

  private async fetchAllZRTerritories(apiKey: string, tenantId: string): Promise<ZrTerritoryRaw[]> {
    const all: ZrTerritoryRaw[] = [];
    let page = 1;
    let hasNext = true;

    while (hasNext) {
      let response: Response;
      try {
        response = await fetchWithRetry(
          `${this.zrApiBase}.0/territories/search`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-Tenant': tenantId,
              'X-Api-Key': apiKey,
            },
            body: JSON.stringify({ pageNumber: page, pageSize: 1000, orderBy: ['code asc'] }),
            timeout: 10000,
          },
          {
            onRetry: (attempt, err) => this.logger.warn(`ZR territories retry ${attempt} page ${page}: ${err instanceof Error ? err.message : 'HTTP ' + err.status}`),
          },
        );
      } catch (err) {
        this.logger.error(`ZR territories/search error page ${page}: ${err instanceof Error ? err.message : String(err)}`);
        break;
      }

      if (!response.ok) {
        this.logger.error(`ZR territories/search error page ${page}: ${response.status}`);
        break;
      }

      const data = (await response.json()) as { items: ZrTerritoryRaw[]; hasNext: boolean; totalCount: number };
      const items = data.items || [];
      all.push(...items);
      this.logger.log(`ZR territories page ${page}: ${items.length} items (total ${all.length}/${data.totalCount || '?'})`);
      hasNext = data.hasNext === true && items.length > 0;
      page++;
    }

    return all;
  }

  async syncZRHubs(vendorEmail: string): Promise<{ inserted: number }> {
    const config = await this.configModel.findOne(await this.storeFilter(vendorEmail)).lean().exec();
    const { apiKey, tenantId } = this.getZrCredentials(config);

    const allHubs = await this.fetchAllZRHubs(apiKey, tenantId);
    this.logger.log(`ZR hubs sync: fetched ${allHubs.length} hubs`);

    const territoryIds = [...new Set(allHubs.map((h) => h.address?.cityTerritoryId).filter(Boolean) as string[])];

    const wilayas =
      territoryIds.length > 0
        ? await this.wilayaModel
            .find({ zrexpress_uuid: { $in: territoryIds } })
            .lean()
            .exec()
        : [];

    const territoryToWilaya = new Map<string, string>();
    wilayas.forEach((w) => {
      if (w.zrexpress_uuid) territoryToWilaya.set(w.zrexpress_uuid, w.code);
    });

    const hubDocs = allHubs.map((h) => {
      const addressParts = [h.address?.street, h.address?.city, h.address?.district].filter(Boolean);
      const wilayaCode = h.address?.cityTerritoryId ? territoryToWilaya.get(h.address.cityTerritoryId) || '' : '';

      return {
        hubId: h.id,
        name: h.name || 'Unknown Hub',
        type: h.type || '',
        isPickupPoint: h.isPickupPoint ?? true,
        address: addressParts.join(', ') || '',
        wilayaCode,
        phone: h.phone?.number1 || '',
        openingHours: h.openingHours || '',
      };
    });

    this.logger.log(`First hubDoc sample: ${JSON.stringify(hubDocs[0])}`);
    this.logger.log(`Mapped ${hubDocs.length} hubs, resolved ${territoryToWilaya.size} territory-to-wilaya mappings`);

    if (hubDocs.length === 0) return { inserted: 0 };

    await this.zrHubModel.deleteMany({});
    try {
      const inserted = await this.zrHubModel.insertMany(hubDocs, { ordered: false });
      this.logger.log(`ZR hubs insertMany returned ${inserted.length} docs`);
    } catch (err: unknown) {
      if (err && typeof err === 'object') {
        this.logger.error(`ZR hubs insertMany error, keys: ${Object.keys(err).join(', ')}, code: ${(err as Record<string, unknown>).code}, name: ${(err as Record<string, unknown>).name}`);
        if ('code' in err && (err as { code: number }).code === 11000) {
          this.logger.warn('Duplicate key(s) during ZR hub insertMany (concurrent sync) — ignoring');
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const countInDb = await this.zrHubModel.countDocuments();
    this.logger.log(`Total ZrHub docs in DB after sync: ${countInDb}`);
    return { inserted: hubDocs.length };
  }

  private async fetchAllZRHubs(apiKey: string, tenantId: string): Promise<ZrHubRaw[]> {
    const all: ZrHubRaw[] = [];
    let page = 1;
    let hasNext = true;

    while (hasNext) {
      let response: Response;
      try {
        response = await fetchWithRetry(
          `${this.zrApiBase}/hubs/search`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-Tenant': tenantId,
              'X-Api-Key': apiKey,
            },
            body: JSON.stringify({ pageNumber: page, pageSize: 100, orderBy: ['name asc'] }),
            timeout: 10000,
          },
          {
            onRetry: (attempt, err) => this.logger.warn(`ZR hubs retry ${attempt} page ${page}: ${err instanceof Error ? err.message : 'HTTP ' + err.status}`),
          },
        );
      } catch (err) {
        this.logger.error(`ZR hubs/search error page ${page}: ${err instanceof Error ? err.message : String(err)}`);
        break;
      }

      if (!response.ok) {
        this.logger.error(`ZR hubs/search error page ${page}: ${response.status}`);
        break;
      }

      const body = (await response.json()) as { items: ZrHubRaw[]; hasNext: boolean; totalCount: number };
      const items = body.items || [];

      this.logger.log(`ZR hubs page ${page}: ${items.length} hubs (total ${all.length + items.length}/${body.totalCount || '?'})`);

      all.push(...items);

      hasNext = body.hasNext === true && items.length > 0;
      page++;
    }

    return all;
  }

  async getZRHubs(wilayaCode?: string): Promise<ZrHub[]> {
    const filter = wilayaCode ? { wilayaCode } : {};
    return this.zrHubModel.find(filter).sort({ name: 1 }).lean().exec();
  }

  async getDhdDesks(wilayaCode?: string): Promise<DhdDesk[]> {
    const filter = wilayaCode ? { wilayaCode } : {};
    return this.dhdDeskModel.find(filter).sort({ nom: 1 }).lean().exec();
  }

  async getDhdCommunes(vendorEmail: string, wilayaCode: string): Promise<DhdCommuneOption[]> {
    if (!wilayaCode) {
      throw new AppException(AppErrorCode.VALIDATION_REQUIRED, { field: 'wilayaCode' });
    }
    const normalized = String(Number(wilayaCode));
    if (!/^\d{1,2}$/.test(normalized) || Number(normalized) < 1 || Number(normalized) > 58) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'wilayaCode' });
    }

    const handler = this.deliveryCompanyRegistry.getHandler('dhd');
    if (!handler?.listCommunes) {
      throw new AppException(AppErrorCode.DELIVERY_HANDLER_NOT_FOUND, { companyId: 'dhd' });
    }

    const storeId = await this.storeIdFor(vendorEmail);
    // DHD's own option shape is narrower than the provider-neutral one (it always reports
    // `hasStopDesk`), so the shared declaration is re-narrowed here. No behaviour change.
    return (await handler.listCommunes(normalized, {
      storeId: storeId ? String(storeId) : undefined,
      vendorEmail,
    })) as DhdCommuneOption[];
  }

  /**
   * Noest's commune list for one wilaya. Same contract as `getDhdCommunes`: the vendor's store is
   * resolved from the session and handed to the handler, which owns the credentials.
   */
  async getNoestCommunes(vendorEmail: string, wilayaCode: string): Promise<NoestCommuneOption[]> {
    if (!wilayaCode) {
      throw new AppException(AppErrorCode.VALIDATION_REQUIRED, { field: 'wilayaCode' });
    }
    const normalized = String(Number(wilayaCode));
    if (!/^\d{1,2}$/.test(normalized) || Number(normalized) < 1 || Number(normalized) > 58) {
      throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'wilayaCode' });
    }

    const handler = this.deliveryCompanyRegistry.getHandler('noest');
    if (!handler?.listCommunes) {
      throw new AppException(AppErrorCode.DELIVERY_HANDLER_NOT_FOUND, { companyId: 'noest' });
    }

    const storeId = await this.storeIdFor(vendorEmail);
    const communes = await handler.listCommunes(normalized, {
      storeId: storeId ? String(storeId) : undefined,
      vendorEmail,
    });
    return communes.map((c) => ({
      name: c.name,
      wilayaId: c.wilayaId,
      postalCode: c.postalCode,
    }));
  }

  /**
   * storeId-keyed variants for the public storefront (PLAN_STORE_ID_MIGRATION.md).
   * The `vendorEmail` variants above are deprecated but still resolve identically, since
   * the store↔email mapping is 1:1.
   */
  async getConfigsByStoreId(storeId: string): Promise<DeliveryConfig | null> {
    if (!Types.ObjectId.isValid(storeId)) return null;
    // Public storefront read: carrier credentials must never leave the server, so this path
    // neither decrypts them nor returns the raw (possibly encrypted) blob.
    return this.getConfigsByFilter({ storeId: new Types.ObjectId(storeId) }, { includeCredentials: false });
  }

  async getAttributionsByStoreId(storeId: string): Promise<DeliveryAttribution | null> {
    if (!Types.ObjectId.isValid(storeId)) return null;
    return this.attributionModel.findOne({ storeId: new Types.ObjectId(storeId) }).exec();
  }

  async getConfigs(
    vendorEmail: string,
    options: { includeCredentials?: boolean } = {},
  ): Promise<DeliveryConfig | null> {
    return this.getConfigsByFilter(await this.storeFilter(vendorEmail), {
      includeCredentials: options.includeCredentials ?? true,
    });
  }

  private async getConfigsByFilter(
    filter: Record<string, any>,
    options: { includeCredentials?: boolean } = {},
  ): Promise<DeliveryConfig | null> {
    const config = await this.configModel.findOne(filter).lean().exec();
    if (!config) return config;

    // Public reads (the storefront) get a sanitised view: a `hasCredentials` flag is enough
    // for it to reason about configuration, while the API keys/tokens stay on the server.
    if (options.includeCredentials === false) {
      const publicConfig: any = config;
      delete publicConfig.vendorEmail;
      delete publicConfig.vendorId;
      delete publicConfig.storeId;
      for (const company of Object.values(config.companies ?? {})) {
        if (!company || typeof company !== 'object') continue;
        const credentials = (company as any).credentials;
        delete (company as any).storeId;
        (company as any).hasCredentials = Boolean(credentials && Object.keys(credentials).length > 0);
        delete (company as any).credentials;
      }
      return publicConfig as DeliveryConfig;
    }

    if (config.companies) {
      const key = this.encryptionKey;
      for (const company of Object.values(config.companies)) {
        if (company.credentials) {
          company.credentials = decryptRecord(company.credentials, key);
        }
      }
    }
    return config;
  }

  async saveConfig(vendorEmail: string, dto: SaveDeliveryConfigDto): Promise<DeliveryConfig> {
    const setPaths: Record<string, unknown> = {};
    const disabling = dto.status === 'disabled';

    if (dto.credentials !== undefined) {
      const key = this.encryptionKey;
      setPaths[`companies.${dto.companyId}.credentials`] = encryptRecord(dto.credentials, key);
    }
    if (dto.status !== undefined) {
      setPaths[`companies.${dto.companyId}.status`] = dto.status;
    }
    if (dto.statusSyncEnabled !== undefined) {
      setPaths[`companies.${dto.companyId}.statusSyncEnabled`] = dto.statusSyncEnabled;
    }
    if (dto.statusStateOverrides !== undefined) {
      setPaths[`statusStateOverrides.${dto.companyId}`] = this.validateOverrides(
        dto.statusStateOverrides,
        isNormalizedStatus,
        'statusStateOverrides',
      );
    }
    if (dto.statusSignalOverrides !== undefined) {
      setPaths[`statusSignalOverrides.${dto.companyId}`] = this.validateOverrides(
        dto.statusSignalOverrides,
        (value): boolean => (CARRIER_ORDER_SIGNALS as readonly string[]).includes(value),
        'statusSignalOverrides',
      );
    }

    let becomingDefault = false;
    if (dto.isDefault === true && !disabling) {
      const current = await this.configModel.findOne(await this.storeFilter(vendorEmail)).exec();
      becomingDefault = current?.companies?.[dto.companyId]?.isDefault !== true;
      if (current?.companies) {
        for (const cId of Object.keys(current.companies)) {
          if (cId !== dto.companyId) {
            setPaths[`companies.${cId}.isDefault`] = false;
          }
        }
      }
      setPaths[`companies.${dto.companyId}.isDefault`] = true;
    } else if (dto.isDefault === false || disabling) {
      // A disabled company can never remain the default: it is no longer offered for new orders.
      setPaths[`companies.${dto.companyId}.isDefault`] = false;
    }

    const storeId = await this.storeIdFor(vendorEmail);
    if (storeId) setPaths.storeId = storeId;

    const config = await this.configModel.findOneAndUpdate({ vendorEmail }, { $set: setPaths }, { upsert: true, new: true }).exec();

    // A company *becoming* the default is also applied to every wilaya, so the vendor never has to
    // attribute each wilaya by hand. Re-saving the already-default company's credentials does NOT
    // re-apply, so a vendor's deliberate per-wilaya overrides survive that edit.
    if (dto.isDefault === true && becomingDefault) {
      await this.applyCompanyToAllWilayas(vendorEmail, dto.companyId, storeId);
    }

    // H12: credential changes are the highest-value audit event on this surface. Only the fact
    // that credentials changed (and the non-secret settings) are recorded - never the values.
    await this.auditService.record({
      action: AuditAction.STORE_UPDATE,
      actorEmail: vendorEmail,
      storeId: storeId ? String(storeId) : null,
      resourceType: ResourceType.STORE,
      resourceId: storeId ? String(storeId) : null,
      details: {
        operation: 'delivery_config_save',
        companyId: dto.companyId,
        credentialsChanged: dto.credentials !== undefined,
        status: dto.status,
        isDefault: dto.isDefault,
        statusSyncEnabled: dto.statusSyncEnabled,
      },
    });

    return config;
  }

  /**
   * Validates a carrier override map before it is written to the config.
   *
   * Keys are carrier states and end up as MongoDB field names, so an empty key, a dot or a
   * leading `$` is refused (they would either be unreachable or inject a path). Values must be
   * in the provider-neutral catalogue the caller passes; an unknown value would silently make a
   * state unreadable, so it is rejected instead of dropped.
   */
  private validateOverrides(
    input: Record<string, string>,
    isAllowed: (value: string) => boolean,
    field: string,
  ): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [rawKey, rawValue] of Object.entries(input ?? {})) {
      const key = String(rawKey ?? '').trim();
      const value = String(rawValue ?? '').trim();
      if (!key || key.length > 120 || /[.$]/.test(key)) {
        throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field, value: key });
      }
      if (!isAllowed(value)) {
        throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field, value });
      }
      out[key] = value;
    }
    return out;
  }

  /**
   * Writes `every wilaya → companyId` into the store's delivery attribution document, creating it
   * when absent. Used when a company becomes the default so it is applied store-wide in one step.
   */
  private async applyCompanyToAllWilayas(
    vendorEmail: string,
    companyId: string,
    storeId: Types.ObjectId | null,
  ): Promise<void> {
    const wilayas = await this.wilayaModel.find({}, { code: 1 }).lean().exec();
    const attributions: Record<string, string> = {};
    for (const w of wilayas) {
      if (w.code) attributions[w.code] = companyId;
    }
    const set: Record<string, unknown> = { vendorEmail, attributions };
    if (storeId) set.storeId = storeId;
    await this.attributionModel.findOneAndUpdate({ vendorEmail }, { $set: set }, { upsert: true, new: true }).exec();
  }


  async getAttributions(vendorEmail: string): Promise<DeliveryAttribution | null> {
    return this.attributionModel.findOne(await this.storeFilter(vendorEmail)).exec();
  }
  async saveAttributions(vendorEmail: string, dto: SaveAttributionsDto): Promise<DeliveryAttribution> {
    const storeId = await this.storeIdFor(vendorEmail);
    const baseSet: Record<string, unknown> = { vendorEmail, attributions: dto.attributions };
    if (storeId) baseSet.storeId = storeId;

    const entries = Object.entries(dto.attributions);
    if (entries.length === 0) {
      return this.attributionModel.findOneAndUpdate({ vendorEmail }, { $set: baseSet }, { upsert: true, new: true }).exec();
    }

    const wilayaCodes = [...new Set(entries.map(([k]) => k))];
    const companySlugs = [...new Set(entries.map(([, v]) => v))];

    const [foundWilayas, companies] = await Promise.all([
      this.wilayaModel
        .find({ code: { $in: wilayaCodes } })
        .lean()
        .exec(),
      this.deliveryCompaniesService.getAll(),
    ]);

    const validWilayaCodes = new Set(foundWilayas.map((w) => w.code));
    const validCompanySlugs = new Set(companies.map((c) => c.slug));

    for (const [wilayaCode, companyId] of entries) {
      if (!validWilayaCodes.has(wilayaCode)) {
        throw new AppException(AppErrorCode.DELIVERY_INVALID_WILAYA, { wilayaCode });
      }
      if (!validCompanySlugs.has(companyId)) {
        throw new AppException(AppErrorCode.VALIDATION_INVALID_VALUE, { field: 'attributions', value: companyId });
      }
    }

    const result = await this.attributionModel.findOneAndUpdate({ vendorEmail }, { $set: baseSet }, { upsert: true, new: true }).exec();

    return result;
  }

  private getZrCredentials(config: DeliveryConfig | null): { apiKey: string; tenantId: string } {
    const rawCreds = config?.companies?.['zr-express']?.credentials || {};
    const key = this.encryptionKey;
    const creds = decryptRecord(rawCreds, key);
    return {
      apiKey: creds.apiKey || '',
      tenantId: creds.tenantId || '',
    };
  }

  async getTerritories(vendorEmail: string): Promise<Record<string, unknown>> {
    const config = await this.configModel.findOne(await this.storeFilter(vendorEmail)).exec();
    const { apiKey, tenantId } = this.getZrCredentials(config);

    const doFetch = async (body: Record<string, unknown>) => {
      try {
        const response = await fetchWithRetry(
          `${this.zrApiBase}.0/territories/search`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-Tenant': tenantId,
              'X-Api-Key': apiKey,
            },
            body: JSON.stringify(body),
            timeout: 10000,
          },
          {
            onRetry: (attempt, err) => this.logger.warn(`ZR territories retry ${attempt}: ${err instanceof Error ? err.message : 'HTTP ' + err.status}`),
          },
        );

        if (!response.ok) {
          this.logger.error(`ZR Express territories/search error: ${response.status}`);
          return null;
        }
        return response.json() as Promise<{ items: Array<Record<string, unknown>> }>;
      } catch (err) {
        this.logger.error(`ZR Express territories/search error: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      }
    };

    try {
      const all = await doFetch({ pageNumber: 1, pageSize: 1000, orderBy: ['code asc'] });
      if (!all?.items) return { error: 'No territories returned' };

      const wilayas = all.items.filter((t: Record<string, unknown>) => t.level === 'wilaya');

      const allCommunes = all.items.filter((t: Record<string, unknown>) => t.level === 'commune');

      // this.logger.log(`ZR Express: ${wilayas.length} wilayas, ${allCommunes.length} communes`);
      // allCommunes.forEach(c => {
      //   this.logger.log(`ZR Commune: "${c.name}" (code: ${c.code}, postalCode: ${c.postalCode}, parentId: ${c.parentId})`);
      // });

      const outputPath = path.resolve(__dirname, '../../../zr-express-territories.json');
      fs.writeFileSync(outputPath, JSON.stringify(all.items, null, 2), 'utf8');
      this.logger.log(`ZR Express territories saved to ${outputPath}`);

      const wilayaMap = new Map<string, Record<string, unknown>>();
      wilayas.forEach((w) => {
        const id = w.id as string;
        const communes = allCommunes.filter((c) => c.parentId === id);
        wilayaMap.set(id, { ...w, communes });
      });

      return { wilayas: [...wilayaMap.values()] };
    } catch (err) {
      this.logger.error(`ZR Express territories/search failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
      return { error: err instanceof Error ? err.message : 'Unknown error' };
    }
  }
}
