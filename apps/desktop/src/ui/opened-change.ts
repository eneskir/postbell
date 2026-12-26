import { useMemo, useState } from "react";
import { changeBetween, type Change } from "../core/card-changes.ts";
import type { ReviewedPackage } from "../core/packages.ts";

// What changed in the package on the card since the designer opened it, while it waits for a decision; null when nothing did.
// `own`: the manifest the designer's own corrections gave a package; that change is no news to them.
export function useOpenedChange(pkg: ReviewedPackage | null, open: boolean, own: string | null): Change | null {
  const [opened, setOpened] = useState(pkg);
  const same = opened !== null && pkg !== null && opened.brand === pkg.brand && opened.dir === pkg.dir;
  if (opened !== pkg && (!(same && open) || pkg.manifest === own)) setOpened(pkg);
  return useMemo(() => (same && open ? changeBetween(opened, pkg) : null), [same, open, opened, pkg]);
}
