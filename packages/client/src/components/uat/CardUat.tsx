import { UAT_COPY, uatLabel, type FeatureUat } from "@featra/work-format/uat";
import { useUatNav } from "./uat-nav.tsx";
import { UatStuck } from "./UatStuck.tsx";

/**
 * A feature card's UAT line (STORY-93): where it stands, or once every scenario passed how its merge does (STORY-94),
 * and the link to its run; and why no Tester is writing, with no way to retry on a card only shown (`closed`, BUG-157).
 */
export function CardUat({ id, uat, closed }: { id: string; uat: FeatureUat; closed?: boolean }) {
  const nav = useUatNav();
  return (
    <>
      <p className="meta card-uat" data-uat={uat.merge?.state ?? uat.status}>
        {uatLabel(uat)}
        {nav && (
          <button type="button" className="card-link" data-control="link" onClick={() => nav.openRun(id)}>
            {UAT_COPY.openRun}
          </button>
        )}
      </p>
      <UatStuck id={id} status={uat.status} closed={closed} />
    </>
  );
}
