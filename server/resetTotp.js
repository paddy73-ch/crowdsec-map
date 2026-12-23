// Switches off two-factor (TOTP) of one account from the command line, for the case that
// the phone and the recovery codes are gone and no other admin can do it in Settings > Users:
//   docker exec crowdsec-map node server/resetTotp.js <user name>
//   docker exec crowdsec-map node server/resetTotp.js --builtin     (the login from the env file)
// Restart the container afterwards: the app keeps the users in memory.
import { chmod, readFile, rename, writeFile } from "node:fs/promises";
import { config } from "./config.js";

const target = process.argv[2];
if (!target) {
  console.error("Usage: node server/resetTotp.js <user name> | --builtin");
  process.exit(2);
}

const file = config.usersFile;
let data;
try {
  data = JSON.parse(await readFile(file, "utf8"));
} catch (error) {
  console.error(`Cannot read ${file}: ${error.message}`);
  process.exit(1);
}

if (target === "--builtin") {
  if (!data.builtin?.totp) {
    console.log("Two-factor is not on for the built-in login.");
    process.exit(0);
  }
  delete data.builtin.totp;
  data.builtin.tokenVersion = (data.builtin.tokenVersion || 0) + 1;
} else {
  const user = (data.users || []).find((item) => String(item.name).toLowerCase() === target.toLowerCase());
  if (!user) {
    console.error(`No user "${target}" in ${file}`);
    process.exit(1);
  }
  if (!user.totp) {
    console.log(`Two-factor is not on for "${user.name}".`);
    process.exit(0);
  }
  delete user.totp;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
}

await writeFile(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
await rename(`${file}.tmp`, file);
await chmod(file, 0o600).catch(() => {});
console.log(`Two-factor of ${target === "--builtin" ? "the built-in login" : `"${target}"`} is off. Restart the container now.`);
