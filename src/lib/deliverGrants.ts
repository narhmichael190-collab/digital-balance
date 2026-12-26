export type Grant = { grant_id: string; kind: string; amount: number };
export type DeliveryApi = {
  reserve: () => Promise<Grant[]>;
  credit: (grant: Grant) => Promise<unknown>; // must be a no-op for an ID already credited
  confirm: (grantId: string) => Promise<unknown>;
};

// Credit first, confirm second: a failure in between is retried and the repeat credit does nothing.
export async function deliverGrants(api: DeliveryApi) {
  let delivered = 0;
  for (const grant of await api.reserve()) {
    await api.credit(grant);
    await api.confirm(grant.grant_id);
    delivered += 1;
  }
  return delivered;
}
