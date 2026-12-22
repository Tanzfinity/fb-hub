#!/usr/bin/env node
// Control a running local app. LOCAL TEST ONLY.
//   node scripts/local-app/ctl.mjs status
//   node scripts/local-app/ctl.mjs fault action_centre timeout   (or fail | hang | slow [ms])
//   node scripts/local-app/ctl.mjs clear        # remove every fault
//   node scripts/local-app/ctl.mjs reload       # read the database's tables and functions again
//   node scripts/local-app/ctl.mjs reset-log    # empty the request log
import process from "node:process";

const [action, name, mode, ms] = process.argv.slice(2);
const API = `http://127.0.0.1:${process.env.LOCAL_API_PORT ?? Number(process.env.LOCAL_APP_PORT ?? 3100) + 1}`;
const requests = {
  status: ["health"],
  fault: ["fault", { name, mode, ms }],
  clear: ["fault", { clear: true }],
  reload: ["reload", {}],
  "reset-log": ["reset-log", {}],
};
if (!requests[action]) {
  console.error(
    "Use: status | fault <name> <fail|timeout|hang|slow> [ms] | clear | reload | reset-log",
  );
  process.exit(1);
}
const [path, body] = requests[action];
const response = await fetch(`${API}/__local/${path}`, {
  method: body ? "POST" : "GET",
  body: body && JSON.stringify(body),
});
console.log(JSON.stringify(await response.json()));
process.exit(response.ok ? 0 : 1);
