/**
 * The dashboard's viewing store: whether the overlay panel is open. A shared
 * handle — `apply` constructs it once and passes the same handle to the
 * sidebar trigger and the overlay panel, so the trigger's open write and the
 * panel's read/write land on one instance.
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-runtime/client'

/** Viewing state carried by the store. */
type BillingState = { open: boolean }

/** The complete write set: open and close are the only transitions. */
type BillingActions = {
  open: (draft: BillingState) => void
  close: (draft: BillingState) => void
}

/**
 * Create the shared open/close store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createBillingStore(): EngineStoreHandle<BillingState, BillingActions> {
  return defineStore({
    init: (): BillingState => ({ open: false }),
    actions: {
      open: (draft) => { draft.open = true },
      close: (draft) => { draft.open = false },
    },
  })
}
