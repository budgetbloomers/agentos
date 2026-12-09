// Railway project "agentos-tick" — the scheduled AgentOS tick (2026-12-09: "I already have a railway plan so we can run it
// off there so we dont need to run of this pc"). One cron service; the code is uploaded with `railway up` from a clean
// checkout of main (source: empty — Railway never needs access to the GitHub repo). The seven keys are service variables
// set with `railway variables`, never written here (unmanaged — this file does not own them).
// To plan/apply: the repo carries no npm dependencies, so install the SDK without saving it — `npm i --no-save railway` —
// then `railway config plan` / `railway config apply`.
import { defineRailway, empty, project, service } from "railway/iac";

export default defineRailway(() => {
  const tick = service("tick", {
    source: empty(),
    build: { builder: "DOCKERFILE", dockerfilePath: "tools/railway/Dockerfile" },
    deploy: {
      cronSchedule: "*/15 * * * *",   // UTC; the tick itself gates SAST working hours and the referrals slots
      restartPolicyType: "NEVER",      // a cron run must end
      region: "europe-west4-drams3a",  // EU (Amsterdam): staff data stays in the EU, as with Supabase and Cloudflare
    },
  });

  // variables.managed false: IaC never reads or writes the service variables, so an apply can never wipe the keys
  return project("agentos-tick", { resources: [tick], variables: { managed: false } } as any);
});
