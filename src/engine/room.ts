// Room conditions: the air temperature and air pressure of the lab.
//
// Everything in the engine that used to assume "25 °C and 1 atm" reads these instead:
// liquids poured from a bottle arrive at room temperature, warm or cold liquids drift back
// towards it, the air above a liquid is at room pressure, and water boils where its vapour
// pressure equals the room's pressure (so a lab in the hills boils water below 100 °C).
//
// The defaults are exactly the old constants (25 °C, 101.325 kPa), so every shared fixture
// and the app's Dart port give the same results unless a lab changes the room.

export interface RoomConditions {
  /** Air temperature of the lab, °C. */
  tempC: number;
  /** Air pressure of the lab, kPa (101.325 = one standard atmosphere, sea level). */
  kPa: number;
}

export const STANDARD_ROOM: Readonly<RoomConditions> = Object.freeze({ tempC: 25, kPa: 101.325 });
export const STANDARD_KPA = 101.325;

/** Molar enthalpy of vaporisation of water near its boiling point, J/mol. */
const DH_VAP = 40660;
const R = 8.314;

let room: RoomConditions = { ...STANDARD_ROOM };

/** Change the room (only the fields given). Values are clamped to what a school lab can be. */
export function setRoom(r: Partial<RoomConditions>) {
  if (r.tempC !== undefined && Number.isFinite(r.tempC)) room.tempC = Math.min(45, Math.max(5, r.tempC));
  if (r.kPa !== undefined && Number.isFinite(r.kPa)) room.kPa = Math.min(108, Math.max(60, r.kPa));
}

export function getRoom(): RoomConditions {
  return { ...room };
}

export function roomTempC(): number {
  return room.tempC;
}

export function roomKPa(): number {
  return room.kPa;
}

/** Back to 25 °C and one atmosphere. */
export function resetRoom() {
  room = { ...STANDARD_ROOM };
}

/**
 * Boiling point of water at a given air pressure (Clausius–Clapeyron, ΔHvap 40.66 kJ/mol):
 * 1/T = 1/373.15 − R·ln(P/P₀)/ΔHvap. About 100 °C at sea level, about 97 °C at 1000 m.
 */
export function boilingPointC(kPa: number = room.kPa): number {
  if (kPa === STANDARD_KPA) return 100;
  const invT = 1 / 373.15 - (R * Math.log(kPa / STANDARD_KPA)) / DH_VAP;
  return 1 / invT - 273.15;
}

/** Typical air pressure (kPa) at a height above sea level, in metres (standard atmosphere). */
export function pressureAtAltitude(m: number): number {
  return STANDARD_KPA * Math.pow(1 - 2.25577e-5 * m, 5.25588);
}
