Aircraft drawings, named by ICAO type code: B738.png, A320.png, CRJ9.png ...
White lines on a transparent background, side view, nose pointing right.
The page looks here first. If there is no file for a type, it falls back to the drawn
outlines in shapes.js only if FALLBACK_OUTLINES is true in shapes.js (it is currently false,
so a type with no file here shows no drawing).

To make one drawing serve several types, add them to PLANE_IMAGE_ALIAS in shapes.js.
The 737 drawing (B738.png) is also used for the 737-600/-700/-900, and the neo versions use
their ceo drawings (A19N->A319, A20N->A320). The A321neo/LR/XLR have their own
drawing, A21N.png (the XLR sometimes appears as A21X, which uses it too).
The 737 MAX drawing (B38M.png) is also used for the MAX 7, 9 and 10.
The CRJ-900 drawing (CRJ9.png) also stands in for the CRJ-700 and CRJ-1000 (different lengths).
E75L.png - Embraer E175 (E75S aliased to it)
B712.png - Boeing 717-200
A223.png - Airbus A220-300 (A221 aliased to it)
EC45.png - Airbus EC145 helicopter (EC35 / EC135 aliased to it); converted with the checkerboard background ignored
