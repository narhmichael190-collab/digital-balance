export type Grant = { grant_id: string; kind: string; amount: number };
export type DeliveryApi = {
  reserve: () => Promise<Grant[]>;
  commit: (grantId: string) => Promise<boolean>; // false: another device holds it now
  credit: (grant: Grant) => Promise<unknown>; // must be a no-op for an ID already credited
  confirm: (grantId: string) => Promise<unknown>;
};

// Commit before adding coins, confirm after: any failure in between is retried on this device.
export async function deliverGrants(api: DeliveryApi) {
  let delivered = 0;
  for (const grant of await api.reserve()) {
    if (!(await api.commit(grant.grant_id))) continue;
    await api.credit(grant);
    await api.confirm(grant.grant_id);
    delivered += 1;
  }
  return delivered;
}
