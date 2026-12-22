import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const version = fs.readFileSync(path.join(__dirname, "VERSION"), { encoding: "utf8" });

const banner = `
   __         __     ______     __  __     __     _____
  /\\ \\       /\\ \\   /\\  __ \\   /\\ \\/\\ \\   /\\ \\   /\\  __-.
  \\ \\ \\____  \\ \\ \\  \\ \\ \\/\\_\\  \\ \\ \\_\\ \\  \\ \\ \\  \\ \\ \\/\\ \\
   \\ \\_____\\  \\ \\_\\  \\ \\___\\_\\  \\ \\_____\\  \\ \\_\\  \\ \\____-
    \\/_____/   \\/_/   \\/___/_/   \\/_____/   \\/_/   \\/____/
  
  Version ${version}
  Copyright (c) 2022 - ${new Date().getFullYear()} Shrihari Prakasam

  View License: https://github.com/shrihari-prakash/liquid/blob/main/LICENSE
  Sponsor: https://github.com/sponsors/shrihari-prakash
`;

console.log(banner);
