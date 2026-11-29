import {
  availableTransitions,
  buildStatusLookup,
} from './mappers/admin-order-response.mapper';

const lookup = buildStatusLookup([]);

function slugs(raw: unknown, source: string | null, isArchived = false): string[] {
  return availableTransitions(raw, source, isArchived, lookup).map((status) => status.slug);
}

describe('availableTransitions (admin order V1 matrix)', () => {
  it('offers confirm and cancel from placed', () => {
    expect(slugs('placed', 'ONLINE')).toEqual(['confirmed', 'cancelled']);
  });

  it('offers dispatch and cancel from confirmed', () => {
    expect(slugs('confirmed', 'MANUAL')).toEqual(['dispatched', 'cancelled']);
  });

  it('offers in-transit and cancel from dispatched', () => {
    expect(slugs('dispatched', 'ONLINE')).toEqual(['in-transit', 'cancelled']);
  });

  it('offers delivered and cancel from in-transit', () => {
    expect(slugs('in-transit', 'ONLINE')).toEqual(['delivered', 'cancelled']);
  });

  it('offers returned for a delivered POS sale', () => {
    expect(slugs('delivered', 'POS')).toEqual(['returned']);
  });

  it('offers nothing for a delivered online order', () => {
    expect(slugs('delivered', 'ONLINE')).toEqual([]);
  });

  it('offers nothing for terminal statuses', () => {
    expect(slugs('cancelled', 'ONLINE')).toEqual([]);
    expect(slugs('returned', 'POS')).toEqual([]);
  });

  it('offers nothing for an archived order regardless of status', () => {
    expect(slugs('placed', 'ONLINE', true)).toEqual([]);
    expect(slugs('delivered', 'POS', true)).toEqual([]);
  });

  it('normalises a legacy bare status string', () => {
    expect(slugs('placed', 'ONLINE')).toEqual(['confirmed', 'cancelled']);
  });
});
