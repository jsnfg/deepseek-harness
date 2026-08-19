/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-billing`.
 * @module @deepseek-ai/dsh-client-ui-billing/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-billing'

/** Cordis companion plugin name. */
export const name = 'client-ui-billing-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: a pure-consumer plugin registering a trigger into the
 * sidebar footer and a panel into the shell overlay, plus locale dictionaries
 * — its inject face is a single stateless Remote wrapper, and it emits no
 * cordis events and owns no cross-plugin mutable state beyond its viewing store.
 */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
