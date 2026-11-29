'use strict';
// Simple side-view outlines, one per kind of aircraft. They are drawn in code (not copied from
// anywhere) and sized to a 600x190 box. planeFor() maps an ICAO type code like B738 to a kind.
const PLANE_VB = '0 0 600 190';
const PLANES = {
 "narrow": "<g> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M95 74 L66 14 L104 14 L180 74 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M72 80 L150 86 L150 94 L84 94 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M62 74 L452 74 C516 74 563 91 571 106 C563 120 520 127 456 127 L180 127 C125 125 88 106 62 86 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M255 127 L352 153 L376 153 L350 127 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M300 141 L355 141 Q372 141 372 152 Q372 163 355 163 L300 163 Q288 163 288 152 Q288 141 300 141 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M150 92 L470 92\" stroke-dasharray=\"1 11\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M506 89 L534 89 L548 101 L516 100 Z\"/> </g>",
 "wide": "<g> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M100 66 L68 8 L108 8 L190 66 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M70 72 L160 80 L160 90 L84 90 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M60 66 L440 66 C510 66 565 88 574 104 C565 124 515 136 445 136 L190 136 C130 134 88 108 60 84 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M240 136 L360 166 L392 166 L358 136 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M290 148 L360 148 Q382 148 382 160 Q382 172 360 172 L290 172 Q274 172 274 160 Q274 148 290 148 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M150 88 L470 88\" stroke-dasharray=\"1 11\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M500 82 L532 82 L550 98 L508 96 Z\"/> </g>",
 "regional": "<g> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M52 10 L126 10 L126 18 L98 18 L150 82 L88 82 L64 18 L52 18 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M62 84 L430 84 C500 84 560 98 570 108 C560 118 500 124 430 124 L150 124 C110 122 80 108 62 96 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M250 124 L340 148 L362 148 L336 124 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M150 90 L238 92 Q256 94 256 103 Q256 112 238 114 L150 116 Q136 116 136 103 Q136 90 150 90 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M280 96 L440 96\" stroke-dasharray=\"1 10\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M492 93 L516 93 L530 103 L500 102 Z\"/> </g>",
 "turboprop": "<g> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M50 8 L126 8 L126 16 L98 16 L146 80 L86 80 L62 16 L50 16 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M62 82 L420 82 C466 82 500 92 508 106 C500 118 466 126 420 126 L150 126 C108 124 80 108 62 96 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M236 82 L406 82 L406 70 L236 70 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M318 84 L398 84 Q414 84 414 96 Q414 108 398 108 L318 108 Q304 108 304 96 Q304 84 318 84 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M414 90 L430 96 L414 102 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M432 50 C440 76 440 116 432 142\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M150 98 L290 98\" stroke-dasharray=\"1 10\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M458 94 L484 94 L492 104 L464 103 Z\"/> </g>",
 "single": "<g> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M88 88 L70 42 L98 42 L132 84 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M62 100 L112 82 L132 84 L132 100 L80 106 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M70 92 L250 82 L395 82 C422 82 438 90 446 100 C438 112 422 120 395 122 L250 124 L70 100 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M205 70 L385 70 L385 60 L205 60 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M270 70 L252 122\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M345 70 L330 120\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M300 92 L372 92 L380 108 L296 108 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M446 92 L468 96 L468 106 L446 110 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M464 54 C470 80 470 120 464 148\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M262 124 L254 144\"/><circle fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" cx=\"252\" cy=\"150\" r=\"10\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M410 122 L404 144\"/><circle fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" cx=\"402\" cy=\"150\" r=\"10\"/> </g>",
 "biz": "<g> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M52 8 L124 8 L124 16 L98 16 L146 80 L88 80 L64 16 L52 16 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M60 84 L430 84 C505 84 562 98 572 106 C562 114 505 124 430 124 L150 124 C110 122 78 108 60 96 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M240 124 L330 142 L346 142 L322 124 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M326 140 L338 126 L348 142 Z\"/> <path fill=\"#000\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M140 92 L232 93 Q248 95 248 102 Q248 109 232 111 L140 112 Q128 112 128 102 Q128 92 140 92 Z\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M270 98 L440 98\" stroke-dasharray=\"1 10\"/> <path fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\" d=\"M488 93 L520 93 L534 103 L496 102 Z\"/> </g>"
};

const PLANE_KINDS = [
  ['narrow', /^(B73[0-9]|B3[0-9]M|B3XM|B712|B75[0-9]|A31[89]|A32[01]|A19N|A20N|A21N|A22[0-9]|MD8[0-9]|MD90|E19[05]|E29[05]|BCS[13])$/],
  ['wide', /^(B74[0-9]|B76[0-9]|B77[0-9A-Z]|B78[0-9X]|A30[0-9]|A310|A33[0-9]|A34[0-9]|A35[0-9K]|A38[0-9]|MD11|DC10|B52)$/],
  ['regional', /^(CRJ[0-9X]|E135|E145|E170|E17[05]|E75[SL]|ERJ)/],
  ['turboprop', /^(DH8[ABC]|DH8D|AT[4-7][0-9A-Z]|DHC[0-9]|BE20|BE9[0-9]|B190|SF34|E120|JS[0-9]{2}|SW[0-9]|C130)/],
  ['biz', /^(C25[ABCM]|C500|C510|C525|C550|C560|C56X|C650|C680|C68A|C700|C750|CL30|CL35|CL60|GLF[2-7]|G[0-9]{3}|FA[0-9]X|FA[0-9]{2}|F900|F2TH|LJ[0-9]+|H25[ABC]|E50[PL]|E55P|PRM1|HDJT|ASTR|BE40|SF50|EA50|GALX|WW24|C30J)$/],
  ['single', /^(C1[0-9]{2}|C2[01][0-9]|C208|PC12|SR2[02]|SR20|PA[0-9]{2}|P28[A-Z]|M20[A-Z]|BE3[0-9]|DA40|TBM[0-9]|AA5|S22T|COL[0-9]|C82R|PA46|BE58)$/],
];

// Returns the outline markup for a type code, or '' when the type isn't recognised.
function planeFor(code) {
  if (!code) return '';
  const hit = PLANE_KINDS.find(([, re]) => re.test(code));
  return hit ? `<svg viewBox="${PLANE_VB}" xmlns="http://www.w3.org/2000/svg">${PLANES[hit[0]]}</svg>` : '';
}

// ---- real drawings: public/aircraft/CODE.png wins over the drawn outlines above ----
const FALLBACK_OUTLINES = false;   // false = show nothing for types that have no drawing file
const PLANE_IMAGE_ALIAS = {       // types that share one drawing (same side view)
  B736: 'B738', B737: 'B738', B739: 'B738',
  B39M: 'B38M', B37M: 'B38M', B3XM: 'B38M',
  A19N: 'A319', A20N: 'A320',   // the small neos share their ceo's body
  CRJ7: 'CRJ9', CRJX: 'CRJ9',   // CRJ-700 is shorter, CRJ-1000 longer: same look otherwise
  A221: 'A223',                 // A220-100 is a shorter A220-300: same look side-on
  EC35: 'EC45',                 // EC135 / H135 use the EC145 drawing (same fenestron-tail look)
  E75S: 'E75L',                 // E175 short-wing and long-wing variants look the same side-on
  A21X: 'A21N',                 // A321XLR, in case it shows up under its own code
};
let planeToken = 0;
function drawAircraft(el, typeCode) {
  const mine = ++planeToken;       // ignore late answers for an aircraft that is no longer on screen
  el.replaceChildren();
  if (!typeCode) return;
  // Try the type's own drawing first, then the shared one for its family, then the drawn outline.
  const tries = [typeCode];
  if (PLANE_IMAGE_ALIAS[typeCode]) tries.push(PLANE_IMAGE_ALIAS[typeCode]);
  const next = () => {
    if (mine !== planeToken) return;
    if (!tries.length) { if (FALLBACK_OUTLINES) el.innerHTML = planeFor(typeCode); return; }
    const img = new Image();
    img.alt = '';
    img.onload = () => { if (mine === planeToken) el.replaceChildren(img); };
    img.onerror = next;
    img.src = `/aircraft/${tries.shift()}.png`;
  };
  next();
}
