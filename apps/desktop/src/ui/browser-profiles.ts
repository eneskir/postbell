import { useEffect, useState } from "react";
import type { FoundProfile } from "../core/browsers.ts";
import type { Port } from "../core/port.ts";

// The browser profiles on this computer, read each time a panel that shows them opens; null until the first answer.
export function useBrowserProfiles(port: Port, wanted: boolean): readonly FoundProfile[] | null {
  const [profiles, setProfiles] = useState<readonly FoundProfile[] | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void port.links.profiles().then((r) => {
      if (current) setProfiles(r.ok ? r.value : []);
    });
    return () => {
      current = false;
    };
  }, [port, wanted]);
  return profiles;
}
