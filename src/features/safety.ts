// Safety: PPE state and what each piece of safety equipment is for.

import type { InfoKey } from "../scene/world";

export const INFO_TEXT: Record<InfoKey, string> = {
  spatula: "Spatula: takes powders and crystals out of a jar one portion at a time. Never tip a solid straight from the stock jar, and never use the same spatula for two chemicals without wiping it: one grain of the wrong solid can spoil a whole jar. To use it, drag a powder's jar to your vessel, or choose the solid and press Add.",
  splints: "Wooden splints: for testing a gas at the mouth of a tube. Light one in the Bunsen flame; to make a glowing splint, light it and then shake it out so only the tip glows. A lighted splint pops in hydrogen and goes out in carbon dioxide; a glowing splint relights in oxygen. Drag a splint from the pot to use one. Use a fresh splint for each test.",
  fallen: "Glass on the floor: real glass can break when it falls, and can crack where you do not see it. EduLabs does not simulate the impact, so this piece stayed whole. In a real lab, tell the teacher, check it for cracks before you use it again, and never pick up broken glass with your fingers: use the dustpan and brush and the broken-glass bin. Tap it to pick it up.",
  marker: "Marker pen: label every vessel you fill, so you never mix up which tube holds what. Drag the pen to a beaker, flask or tube, let go, and type a short label such as A, B, 0.1 M HCl or Unknown 2. Drag it there again to change the label; leave it empty to wipe it off.",
  aircon: "Air conditioner: it sets the temperature of the room's air. Liquids from the bottles are at room temperature, and anything hot or cold slowly goes back to room temperature, so a warm room speeds reactions up a little and a cool room slows them down. Tap it to change the setting: off, 26, 22 or 18 °C. With it off, the room warms up towards the temperature outside.",
  weather: "Room thermometer and barometer: the air temperature and air pressure of the lab. Air pressure falls the higher above sea level a lab is, and water boils when its vapour pressure reaches the air pressure, so in a lab in the hills water boils below 100 °C. A sealed vessel also starts from the room's air pressure. Change where your lab is in Help and settings.",
  waste: "Liquid chemical-waste container: for compounds of copper, silver, lead, barium, manganese (permanganate), chromium, nickel, cobalt, zinc and mercury, for solids, and for anything unknown. Dilute acids and alkalis and harmless salt solutions go down the sink with plenty of water instead; concentrated acid or alkali is neutralised first. To empty a vessel, pick it up and tip it over the funnel or the sink.",
  forceps: "Forceps (tweezers): for pieces such as magnesium ribbon and marble chips. Pieces are never picked up with fingers, and never dropped in from high up, or the vessel can crack and the liquid splash. To use them, drag the ribbon or chips jar to your vessel.",
  shower: "Safety shower: for large chemical spills on the body or burning clothing. Pull the handle, stand under it for at least 15 minutes and remove contaminated clothing. Call for help.",
  eyewash: "Eyewash station: if a chemical splashes in your eyes, rinse with running water for at least 15 minutes and tell your teacher at once.",
  extinguisher: "Fire extinguisher: for small fires only. Raise the alarm first, and only use it if you have been trained.",
  blanket: "Fire blanket: pull the tapes down and cover the flames to smother them. Used for burning clothing or a small fire.",
  firstaid: "First aid kit: report every injury, however small, to your teacher.",
  exit: "Fire exit: keep this route clear. Know your way out before you start any practical.",
  fume: "Fume cupboard: for reactions that give off toxic or irritating gases. Keep the sash low while working. Today's Level 1 reactions are safe on the open bench.",
  notebook: "Write-up zone: record what you actually see, not what you expect. Your notes are in the Lab notebook panel.",
};

export type PPEKey = "goggles" | "coat" | "gloves";

export interface GreenTally {
  liquidMl: number;
  portions: number;
  drops: number;
  wasteMl: number;
  wasteSolids: number;
}

export const GREEN_TIPS = [
  "Use the smallest amount that shows the result.",
  "Plan before you pour: fewer repeats means less waste.",
  "Metal salts like copper sulfate go in the waste container, never the sink.",
  "Water is cheap but not free: don't over-dilute.",
];
