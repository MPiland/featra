import { UAT_COPY, type FeatureUat } from "@featra/work-format/uat";
import { useUatNav } from "./uat-nav.tsx";
import { UatStuck } from "./UatStuck.tsx";

/** A feature card's UAT line (STORY-93): where it stands, and the link to its run; and why no Tester is writing. */
export function CardUat({ id, uat }: { id: string; uat: FeatureUat }) {
  const nav = useUatNav();
  return (
    <>
      <p className="meta card-uat" data-uat={uat.status}>
        {UAT_COPY.status[uat.status]}
        {nav && (
          <button type="button" className="card-link" data-control="link" onClick={() => nav.openRun(id)}>
            {UAT_COPY.openRun}
          </button>
        )}
      </p>
      <UatStuck id={id} status={uat.status} />
    </>
  );
}
