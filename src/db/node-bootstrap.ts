/**
 * Node.js runtime adapter bootstrap.
 * Importing this module idempotently registers `NodeSqliteAdapter`,
 * `NodeMediaAdapter`, and the `process.env` `RuntimeConfigProvider`.
 */

import {
  hasDefaultDbAdapter,
  hasDefaultMediaStoreAdapter,
  setDefaultDbAdapter,
  setDefaultMediaStoreAdapter,
} from "./adapter";
import { NodeMediaAdapter } from "./adapters/node-media";
import { NodeSqliteAdapter } from "./adapters/node-sqlite";

export function ensureNodeRuntimeAdapters(): void {
  if (!hasDefaultDbAdapter()) {
    setDefaultDbAdapter(new NodeSqliteAdapter());
  }
  if (!hasDefaultMediaStoreAdapter()) {
    setDefaultMediaStoreAdapter(new NodeMediaAdapter());
  }
}

ensureNodeRuntimeAdapters();
