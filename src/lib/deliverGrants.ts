export type Grant = { grant_id: string; kind: string; amount: number };
export type DeliveryApi = {
  reserve: () => Promise<Grant[]>;
  stage: (grant: Grant) => Promise<unknown>; // save locally, not spendable yet
  commit: (grantId: string) => Promise<boolean>; // server: true only for the one wallet that owns it
  release: (grant: Grant) => Promise<unknown>; // make spendable; a no-op if already released
  discard: (grant: Grant) => Promise<unknown>; // drop a staged reward this wallet lost
  confirm: (grantId: string) => Promise<unknown>;
};

// Every step can be repeated. An interrupted delivery starts again from the top on the next run.
export async function deliverGrants(api: DeliveryApi) {
  let delivered = 0;
  let failure: unknown;
  for (const grant of await api.reserve()) {
    try {
      await api.stage(grant);
      if (!(await api.commit(grant.grant_id))) {
        await api.discard(grant);
        continue;
      }
      await api.release(grant);
      await api.confirm(grant.grant_id);
      delivered += 1;
    } catch (error) {
      failure = error;
    }
  }
  if (failure) throw failure;
  return delivered;
}
