// Sterbetafel 2023/2025 für Männer in Deutschland (Periodensterbetafel) – feste Daten, die App lädt sie nicht nach (V20).
// Quelle: Statistisches Bundesamt (Destatis), GENESIS-Online, Tabelle 12621-0001 „Sterbetafel (Periodensterbetafel):
// Deutschland, Jahre, Geschlecht, Vollendetes Alter“, Zeitraum 2023/25, männlich. Lizenz: Datenlizenz Deutschland –
// Namensnennung – Version 2.0. Geprüft gegen die Veröffentlichung vom 7. Juli 2026 (Lebenserwartung bei Geburt 78,82,
// mit 65 noch 17,97 Jahre) und in sich (e(x) aus q(x) nachgerechnet, tests/vorstand-bund.test.mjs).
// Neue Tafel (jedes Jahr im Juli): Werte und `zeitraum` ersetzen, Eckwerte im Test anpassen – siehe docs/ENTWICKLUNG.md.

export const STERBETAFEL = Object.freeze({
  zeitraum: '2023/25',
  geschlecht: 'männlich',
  quelle: 'Statistisches Bundesamt (Destatis), Sterbetafel 2023/25',
  lizenz: 'Datenlizenz Deutschland – Namensnennung – Version 2.0',
  // Sterbewahrscheinlichkeit q(x): Anteil derer im vollendeten Alter x, die vor dem Alter x+1 sterben (x = 0 … 100)
  q: Object.freeze([
    0.00337973, 0.00023848, 0.00017394, 0.00012994, 0.00012837, 0.0000979, 0.00011053, 0.00009229, // 0–7
    0.00009347, 0.00008173, 0.00007482, 0.0000708, 0.00007887, 0.00011179, 0.0001423, 0.00017258, // 8–15
    0.00023277, 0.00029968, 0.00036142, 0.00044782, 0.00047211, 0.00043939, 0.00045814, 0.00042747, // 16–23
    0.00041442, 0.00044904, 0.00047171, 0.00049493, 0.00047103, 0.00048891, 0.0005311, 0.00054641, // 24–31
    0.00059019, 0.00063461, 0.00073586, 0.00076559, 0.00087725, 0.00095712, 0.00099013, 0.00118971, // 32–39
    0.00124893, 0.00134855, 0.00149366, 0.00163003, 0.00177277, 0.00189971, 0.00218745, 0.00236145, // 40–47
    0.00257199, 0.00284628, 0.0031862, 0.00340912, 0.00391463, 0.00428508, 0.00462197, 0.00515809, // 48–55
    0.00568044, 0.00630946, 0.00709894, 0.00789155, 0.00885321, 0.0098336, 0.01100999, 0.01221235, // 56–63
    0.01362106, 0.01495119, 0.01629018, 0.01787807, 0.01937408, 0.02123238, 0.02276645, 0.02496727, // 64–71
    0.02665779, 0.02908224, 0.03167023, 0.03432546, 0.03826994, 0.04087129, 0.0451161, 0.04999682, // 72–79
    0.05628556, 0.0622324, 0.06780268, 0.07629517, 0.08485612, 0.0965306, 0.10862558, 0.12271374, // 80–87
    0.14125873, 0.16113923, 0.18176939, 0.20175957, 0.22695222, 0.25156527, 0.27415755, 0.300763, // 88–95
    0.32307453, 0.34506218, 0.37364562, 0.39574925, 0.41832841, // 96–100
  ]),
  // durchschnittliche (fernere) Lebenserwartung e(x) in Jahren im vollendeten Alter x (x = 0 … 100)
  e: Object.freeze([
    78.82, 78.09, 77.11, 76.12, 75.13, 74.14, 73.15, 72.15, 71.16, 70.17, // 0–9
    69.17, 68.18, 67.18, 66.19, 65.19, 64.2, 63.21, 62.23, 61.25, 60.27, // 10–19
    59.3, 58.32, 57.35, 56.38, 55.4, 54.42, 53.45, 52.47, 51.5, 50.52, // 20–29
    49.55, 48.57, 47.6, 46.63, 45.66, 44.69, 43.72, 42.76, 41.8, 40.84, // 30–39
    39.89, 38.94, 37.99, 37.05, 36.11, 35.17, 34.24, 33.31, 32.39, 31.47, // 40–49
    30.56, 29.65, 28.75, 27.87, 26.98, 26.11, 25.24, 24.38, 23.53, 22.7, // 50–59
    21.87, 21.06, 20.27, 19.49, 18.72, 17.97, 17.24, 16.52, 15.81, 15.11, // 60–69
    14.43, 13.75, 13.09, 12.44, 11.79, 11.16, 10.54, 9.94, 9.34, 8.76, // 70–79
    8.2, 7.66, 7.13, 6.61, 6.12, 5.64, 5.19, 4.76, 4.36, 3.99, // 80–89
    3.66, 3.36, 3.09, 2.85, 2.64, 2.44, 2.28, 2.13, 1.98, 1.87, // 90–99
    1.76, // 100–100
  ]),
});

const index = (alter) => Math.max(0, Math.min(100, Math.floor(Number(alter) || 0)));

/** Sterbewahrscheinlichkeit im vollendeten Alter (ab 100 der Wert für 100) */
export const sterbewahrscheinlichkeit = (alter, tafel = STERBETAFEL) => tafel.q[index(alter)];

/** Noch zu erwartende Lebensjahre im vollendeten Alter (fernere Lebenserwartung) */
export const lebenserwartung = (alter, tafel = STERBETAFEL) => tafel.e[index(alter)];
