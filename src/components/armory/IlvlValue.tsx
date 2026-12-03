/**
 * An item level in both forms: the PvP-scaled value and the equipped one. The surrounding
 * IlvlProvider's data-ilvl decides which shows (pure CSS, so it renders on the server and
 * switching never shifts anything).
 */
export function IlvlValue({ pve, pvp }: { pve: number | null; pvp: number | null }) {
  if (pvp == null) return <>{pve ?? ""}</>;
  return (
    <>
      <span className="group-data-[ilvl=pve]/ilvl:hidden">{pvp}</span>
      <span className="hidden group-data-[ilvl=pve]/ilvl:inline">{pve ?? ""}</span>
    </>
  );
}

/** "292 outside rated PvP" in PvP mode, "344 in rated PvP" in PvE mode. */
export function IlvlOther({ pve, pvp }: { pve: number | null; pvp: number | null }) {
  if (pvp == null || pve == null) return null;
  return (
    <>
      <span className="group-data-[ilvl=pve]/ilvl:hidden">{pve} outside rated PvP</span>
      <span className="hidden group-data-[ilvl=pve]/ilvl:inline">{pvp} in rated PvP</span>
    </>
  );
}
