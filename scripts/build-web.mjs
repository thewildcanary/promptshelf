// Syncs the hosted privacy page: store/privacy.html is the source of truth; web/privacy/index.html is the copy
// served at https://apparel.anoutsideronthehorizon.com/digitals/promptshelf/privacy/.
import fs from "node:fs";
fs.mkdirSync("web/privacy", { recursive: true });
fs.copyFileSync("store/privacy.html", "web/privacy/index.html");
console.log("build-web: copied store/privacy.html -> web/privacy/index.html");
