import ddalgi from "./ddalgi.js?v=15";
import god from "./gameofdeath.js?v=15";
import nunchi from "./nunchi.js?v=15";
import hunmin from "./hunmin.js?v=15";
import apart from "./apart.js?v=15";
import dubu from "./dubu.js?v=15";
import subway from "./subway.js?v=15";
import bunny from "./bunny.js?v=15";
import g369 from "./game369.js?v=15";
import baskin from "./baskin.js?v=15";

export const GAMES = Object.fromEntries(
  [ddalgi, god, nunchi, hunmin, apart, dubu, subway, bunny, g369, baskin]
    .map(g => [g.id, g]));
