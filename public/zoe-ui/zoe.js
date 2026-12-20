(()=>{
"use strict";
const svgIcons={"LayoutDashboard":"<rect width=\"7\" height=\"9\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"5\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"9\" x=\"14\" y=\"12\" rx=\"1\"/><rect width=\"7\" height=\"5\" x=\"3\" y=\"16\" rx=\"1\"/>","Radar":"<path d=\"M19.07 4.93A10 10 0 0 0 6.99 3.34\"/><path d=\"M4 6h.01\"/><path d=\"M2.29 9.62A10 10 0 1 0 21.31 8.35\"/><path d=\"M16.24 7.76A6 6 0 1 0 8.23 16.67\"/><path d=\"M12 18h.01\"/><path d=\"M17.99 11.66A6 6 0 0 1 15.77 16.67\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"m13.41 10.59 5.66-5.66\"/>","Radio":"<path d=\"M16.247 7.761a6 6 0 0 1 0 8.478\"/><path d=\"M19.075 4.933a10 10 0 0 1 0 14.134\"/><path d=\"M4.925 19.067a10 10 0 0 1 0-14.134\"/><path d=\"M7.753 16.239a6 6 0 0 1 0-8.478\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/>","UsersRound":"<path d=\"M18 21a8 8 0 0 0-16 0\"/><circle cx=\"10\" cy=\"8\" r=\"5\"/><path d=\"M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3\"/>","HeartHandshake":"<path d=\"M19.414 14.414C21 12.828 22 11.5 22 9.5a5.5 5.5 0 0 0-9.591-3.676.6.6 0 0 1-.818.001A5.5 5.5 0 0 0 2 9.5c0 2.3 1.5 4 3 5.5l5.535 5.362a2 2 0 0 0 2.879.052 2.12 2.12 0 0 0-.004-3 2.124 2.124 0 1 0 3-3 2.124 2.124 0 0 0 3.004 0 2 2 0 0 0 0-2.828l-1.881-1.882a2.41 2.41 0 0 0-3.409 0l-1.71 1.71a2 2 0 0 1-2.828 0 2 2 0 0 1 0-2.828l2.823-2.762\"/>","Clock3":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6h4\"/>","Gem":"<path d=\"M10.5 3 8 9l4 13 4-13-2.5-6\"/><path d=\"M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z\"/><path d=\"M2 9h20\"/>","Star":"<path d=\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z\"/>","ChevronRight":"<path d=\"m9 18 6-6-6-6\"/>","ChevronDown":"<path d=\"m6 9 6 6 6-6\"/>","Menu":"<path d=\"M4 5h16\"/><path d=\"M4 12h16\"/><path d=\"M4 19h16\"/>","Ellipsis":"<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/>","Search":"<path d=\"m21 21-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/>","X":"<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>","Check":"<path d=\"M20 6 9 17l-5-5\"/>","Bell":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0\"/><path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\"/>","SlidersHorizontal":"<path d=\"M10 5H3\"/><path d=\"M12 19H3\"/><path d=\"M14 3v4\"/><path d=\"M16 17v4\"/><path d=\"M21 12h-9\"/><path d=\"M21 19h-5\"/><path d=\"M21 5h-7\"/><path d=\"M8 10v4\"/><path d=\"M8 12H3\"/>","Eye":"<path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","Bookmark":"<path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/>","CircleUserRound":"<path d=\"M17.925 20.056a6 6 0 0 0-11.851.001\"/><circle cx=\"12\" cy=\"11\" r=\"4\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>","CircleHelp":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3\"/><path d=\"M12 17h.01\"/>","ArrowDownWideNarrow":"<path d=\"m3 16 4 4 4-4\"/><path d=\"M7 20V4\"/><path d=\"M11 4h10\"/><path d=\"M11 8h7\"/><path d=\"M11 12h4\"/>","RotateCcw":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/>","ListFilter":"<path d=\"M2 5h20\"/><path d=\"M6 12h12\"/><path d=\"M9 19h6\"/>","List":"<path d=\"M3 5h.01\"/><path d=\"M3 12h.01\"/><path d=\"M3 19h.01\"/><path d=\"M8 5h13\"/><path d=\"M8 12h13\"/><path d=\"M8 19h13\"/>","LayoutGrid":"<rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"/>","Settings2":"<path d=\"M14 17H5\"/><path d=\"M19 7h-9\"/><circle cx=\"17\" cy=\"17\" r=\"3\"/><circle cx=\"7\" cy=\"7\" r=\"3\"/>","ChartNoAxesCombined":"<path d=\"M12 16v5\"/><path d=\"M16 14v7\"/><path d=\"M20 10v11\"/><path d=\"m22 3-8.646 8.646a.5.5 0 0 1-.708 0L9.354 8.354a.5.5 0 0 0-.707 0L2 15\"/><path d=\"M4 18v3\"/><path d=\"M8 14v7\"/>","CalendarDays":"<path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/><path d=\"M8 14h.01\"/><path d=\"M12 14h.01\"/><path d=\"M16 14h.01\"/><path d=\"M8 18h.01\"/><path d=\"M12 18h.01\"/><path d=\"M16 18h.01\"/>","Play":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/>","CalendarClock":"<path d=\"M16 14v2.2l1.6 1\"/><path d=\"M16 2v4\"/><path d=\"M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5\"/><path d=\"M3 10h5\"/><path d=\"M8 2v4\"/><circle cx=\"16\" cy=\"16\" r=\"6\"/>","Globe2":"<path d=\"M21.54 15H17a2 2 0 0 0-2 2v4.54\"/><path d=\"M7 3.34V5a3 3 0 0 0 3 3a2 2 0 0 1 2 2c0 1.1.9 2 2 2a2 2 0 0 0 2-2c0-1.1.9-2 2-2h3.17\"/><path d=\"M11 21.95V18a2 2 0 0 0-2-2a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>","Timer":"<line x1=\"10\" x2=\"14\" y1=\"2\" y2=\"2\"/><line x1=\"12\" x2=\"15\" y1=\"14\" y2=\"11\"/><circle cx=\"12\" cy=\"14\" r=\"8\"/>","Gift":"<path d=\"M12 7v14\"/><path d=\"M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8\"/><path d=\"M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5\"/><rect x=\"3\" y=\"7\" width=\"18\" height=\"4\" rx=\"1\"/>","RefreshCw":"<path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\"/><path d=\"M8 16H3v5\"/>","Info":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4\"/><path d=\"M12 8h.01\"/>","Smartphone":"<rect width=\"14\" height=\"20\" x=\"5\" y=\"2\" rx=\"2\" ry=\"2\"/><path d=\"M12 18h.01\"/>","Monitor":"<rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\"/><line x1=\"8\" x2=\"16\" y1=\"21\" y2=\"21\"/><line x1=\"12\" x2=\"12\" y1=\"17\" y2=\"21\"/>","UserRoundCheck":"<path d=\"M2 21a8 8 0 0 1 13.292-6\"/><circle cx=\"10\" cy=\"8\" r=\"5\"/><path d=\"m16 19 2 2 4-4\"/>","UserRoundMinus":"<path d=\"M2 21a8 8 0 0 1 13.292-6\"/><circle cx=\"10\" cy=\"8\" r=\"5\"/><path d=\"M22 19h-6\"/>","BookOpen":"<path d=\"M12 7v14\"/><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"/>","Zap":"<path d=\"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z\"/>","CircleCheck":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m9 12 2 2 4-4\"/>","Camera":"<path d=\"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/>","Maximize2":"<path d=\"M15 3h6v6\"/><path d=\"m21 3-7 7\"/><path d=\"m3 21 7-7\"/><path d=\"M9 21H3v-6\"/>","ExternalLink":"<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>","UserRound":"<circle cx=\"12\" cy=\"8\" r=\"5\"/><path d=\"M20 21a8 8 0 0 0-16 0\"/>","UserPlus":"<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><line x1=\"19\" x2=\"19\" y1=\"8\" y2=\"14\"/><line x1=\"22\" x2=\"16\" y1=\"11\" y2=\"11\"/>","Trophy":"<path d=\"M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978\"/><path d=\"M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978\"/><path d=\"M18 9h1.5a1 1 0 0 0 0-5H18\"/><path d=\"M4 22h16\"/><path d=\"M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z\"/><path d=\"M6 9H4.5a1 1 0 0 1 0-5H6\"/>","MessageSquareText":"<path d=\"M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z\"/><path d=\"M7 11h10\"/><path d=\"M7 15h6\"/><path d=\"M7 7h8\"/>","History":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/><path d=\"M12 7v5l4 2\"/>","Video":"<path d=\"m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5\"/><rect x=\"2\" y=\"6\" width=\"14\" height=\"12\" rx=\"2\"/>","Headphones":"<path d=\"M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3\"/>","ListChecks":"<path d=\"M13 5h8\"/><path d=\"M13 12h8\"/><path d=\"M13 19h8\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/>","Clock4":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6l4 2\"/>","BadgeCheck":"<path d=\"M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z\"/><path d=\"m9 12 2 2 4-4\"/>","CircleAlert":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"12\" x2=\"12\" y1=\"8\" y2=\"12\"/><line x1=\"12\" x2=\"12.01\" y1=\"16\" y2=\"16\"/>","CirclePause":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"10\" x2=\"10\" y1=\"15\" y2=\"9\"/><line x1=\"14\" x2=\"14\" y1=\"15\" y2=\"9\"/>","AlarmClock":"<circle cx=\"12\" cy=\"13\" r=\"8\"/><path d=\"M12 9v4l2 2\"/><path d=\"M5 3 2 6\"/><path d=\"m22 6-3-3\"/><path d=\"M6.38 18.7 4 21\"/><path d=\"M17.64 18.67 20 21\"/>","CheckCheck":"<path d=\"M18 6 7 17l-5-5\"/><path d=\"m22 10-7.5 7.5L13 16\"/>","Plus":"<path d=\"M5 12h14\"/><path d=\"M12 5v14\"/>","SquareStack":"<path d=\"M4 10c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2\"/><path d=\"M10 16c-1.1 0-2-.9-2-2v-4c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2\"/><rect width=\"8\" height=\"8\" x=\"14\" y=\"14\" rx=\"2\"/>","Inbox":"<polyline points=\"22 12 16 12 14 15 10 15 8 12 2 12\"/><path d=\"M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\"/>","ChartSpline":"<path d=\"M3 3v16a2 2 0 0 0 2 2h16\"/><path d=\"M7 16c.5-2 1.5-7 4-7 2 0 2 3 4 3 2.5 0 4.5-5 5-7\"/>","CircleDot":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/>","Award":"<path d=\"m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526\"/><circle cx=\"12\" cy=\"8\" r=\"6\"/>","FileText":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/>","TrendingUp":"<path d=\"M16 7h6v6\"/><path d=\"m22 7-8.5 8.5-5-5L2 17\"/>","Sparkles":"<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\"/><path d=\"M20 2v4\"/><path d=\"M22 4h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/>","ScanLine":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><path d=\"M7 12h10\"/>","ChevronLeft":"<path d=\"m15 18-6-6 6-6\"/>","Volume2":"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z\"/><path d=\"M16 9a5 5 0 0 1 0 6\"/><path d=\"M19.364 18.364a9 9 0 0 0 0-12.728\"/>","VolumeX":"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z\"/><line x1=\"22\" x2=\"16\" y1=\"9\" y2=\"15\"/><line x1=\"16\" x2=\"22\" y1=\"9\" y2=\"15\"/>","Copy":"<rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\"/><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\"/>","CheckCircle2":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m9 12 2 2 4-4\"/>"};
/* ZOE 1.1 · Marke und Darstellung (aus brand.mjs der Übergabe 19.12.2026, Aura).
   Gleiche Logik wie brand.mjs, nur als Skriptteil des Bundles (ohne export),
   weil zoe.js und scout-1.1.js als einfache Skripte geladen werden.
   * Webversionen der Drive-PNGs, vollständig und proportional verkleinert.
   * Keine Schrift-/SVG-Marke, kein Filter, kein Beschnitt.
   * Modus "white"/"black" in localStorage zoe.color.v1, Land getrennt davon. */
const zoeBrandMap=Object.freeze({
 /* DE und FR aus dem Paket 1.6.1. */
 DE:{src:'/brand/zoe-de-161.webp',alt:'ZOE★ Star Agency'},
 FR:{src:'/brand/zoe-fr-161.webp',alt:'ZOE★ Star France'}
});
/* ZOE 1.5: Länderumschalter mit Flaggen (oben rechts), zugänglicher Name je Land */
const zoeFlags=Object.freeze({
 DE:{name:'Deutschland',svg:'<svg viewBox="0 0 5 3" width="30" height="18" aria-hidden="true"><rect width="5" height="1" fill="#000"/><rect y="1" width="5" height="1" fill="#D00"/><rect y="2" width="5" height="1" fill="#FFCE00"/></svg>'},
 FR:{name:'Frankreich',svg:'<svg viewBox="0 0 3 2" width="27" height="18" aria-hidden="true"><rect width="1" height="2" fill="#0055A4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#EF4135"/></svg>'}
});
function marketSwitch(current){
 return '<div class="market flags" role="group" aria-label="Land wählen">'+['DE','FR'].map(m=>
  '<button type="button" data-a="market-'+m+'" class="flag'+(current===m?' on':'')+'" aria-pressed="'+(current===m)+'" aria-label="'+zoeFlags[m].name+'" title="'+zoeFlags[m].name+'">'+zoeFlags[m].svg+'</button>').join('')+'</div>';
}
function brandFor(market){
 if(!Object.hasOwn(zoeBrandMap,market))throw new Error('ZOE market required');
 return {...zoeBrandMap[market]};
}
function logo(market){
 const {src,alt}=brandFor(market);
 return '<img class="zoe-brand" width="60" height="60" src="'+src+'" alt="'+alt+'" fetchpriority="high">';
}

function agencyHome(market){
 const name=market==='FR'?'Star France':'Star Agency';
 const title=brandFor(market).alt+' · Dashboard';
 return '<button class="brand zoe" type="button" aria-label="'+title+'" data-a="go-today">'+logo(market)+
 '<span aria-hidden="true"><strong>ZOE<svg class="gold-star" viewBox="0 0 24 24"><path fill="#edb938" d="M12 .75l3.44 7 7.72 1.12-5.58 5.44 1.32 7.68-6.9-3.62-6.9 3.62 1.32-7.68L.84 8.87l7.72-1.12Z"/></svg></strong><small>'+name+'</small></span></button>';
}
function appearanceButton(){
 return '<button type="button" class="appearance" data-appearance aria-label="Dunkelmodus" aria-pressed="false">'+
 '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path class="moon" d="M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g></svg></button>';
}
const zoeColorKey='zoe.color.v1';
function readTheme(){
 try{return localStorage.getItem(zoeColorKey)==='black'?'black':'white'}catch{return 'white'}
}
function applyBrand(shell,market,mode=readTheme()){
 const info=brandFor(market);
 if(!['black','white'].includes(mode))throw new Error('ZOE mode required');
 shell.dataset.zoeMarket=market;
 shell.dataset.zoeTheme=mode;
 shell.querySelectorAll('img.zoe-brand').forEach(img=>{
  img.alt=info.alt;
  if(img.getAttribute('src')!==info.src){img.removeAttribute('data-failed');img.setAttribute('src',info.src)}
 });
 shell.querySelectorAll('[data-zoe-mode]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.zoeMode===mode)));
 shell.querySelectorAll('[data-appearance]').forEach(btn=>{
  btn.setAttribute('aria-pressed',String(mode==='black'));
  btn.title=mode==='black'?'Hell einstellen':'Dunkel einstellen';
 });
 try{localStorage.setItem(zoeColorKey,mode)}catch{}
 return mode;
}
/* Einmal nach mount() aufrufen. Bei neu gerenderten Kopfzeilen logo(market) erneut einsetzen. */
function bindBrand(shell,initialMarket){
 let market=initialMarket,mode=applyBrand(shell,market);
 const click=e=>{
  const toggle=e.target.closest?.('[data-appearance]');
  if(toggle&&shell.contains(toggle)){
   mode=applyBrand(shell,market,mode==='white'?'black':'white');
   return;
  }
  const btn=e.target.closest?.('[data-zoe-mode]');
  if(btn&&shell.contains(btn))mode=applyBrand(shell,market,btn.dataset.zoeMode);
 };
 /* Ladefehler: Platz leer halten (keine Ersatzmarke) und Fehler melden */
 const broken=e=>{
  const img=e.target;
  if(img&&img.matches?.('img.zoe-brand')){img.setAttribute('data-failed','1');console.error('ZOE-Logo konnte nicht geladen werden:',img.getAttribute('src'))}
 };
 shell.addEventListener('click',click);
 shell.addEventListener('error',broken,true);
 return {
  update(next){mode=applyBrand(shell,next,mode);market=next},
  mode(){return mode},
  dispose(){shell.removeEventListener('click',click);shell.removeEventListener('error',broken,true)}
 };
}
// One current LIVE page, opened only after an explicit click. No session forwarding.
// Agent 04 (Abgleich 1.7/1.6): kein zweiter Link-Bau im Browser. Der Server liefert p.liveUrl
// (lib/live/view.ts tiktokLiveUrl). Hier nur die Sperrregeln und der exakte Abgleich mit dem Handle.
function directLiveURL(p,market){
 if(!p||p.live!==true||p.market!==market||p.hidden||p.status==='taken'||p.status==='off')return '';
 if(!p.own && p.eligible!=='free')return '';
 const name=typeof p.handle==='string'?p.handle.trim().replace(/^@/,''):'';
 if(!/^[a-zA-Z0-9._]{2,24}$/.test(name)||name.startsWith('.')||name.endsWith('.'))return '';
 const url='https://www.tiktok.com/@'+name.toLowerCase()+'/live';
 return typeof p.liveUrl==='string'&&p.liveUrl===url?url:'';
}
function liveLink(url,handle){
 if(!url)return '';
 return '<a class="zoe-live-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" aria-label="LIVE von '+esc(handle)+' auf TikTok öffnen">TikTok LIVE '+ic('ExternalLink',16)+'</a>';
}
function roomTestURL(p,publicURL){
 if(!publicURL)return '';
 // Agent 04 (Hinweis 00): fremde Profile (Scout) nie einbetten. www.tiktok.com ist per CSP
 // ueberall gesperrt; dort bleibt nur "LIVE auf TikTok oeffnen".
 if(!p.own)return '';
 // Only supplied by an authorized server-side adapter for the selected team.
 return typeof p.backstageRoomId==='string' && /^[1-9][0-9]{0,19}$/.test(p.backstageRoomId)
  ? 'https://live-backstage.tiktok.com/portal/anchor/live/room?id='+p.backstageRoomId+'&enter_from=live_list':'';
}
function roomTestMarkup(p,url,external){
 return '<div class="room-test" data-id="'+esc(p.id)+'"><p>Einbettung im Test · '+esc(p.handle)+'</p>'+
   '<p class="room-help">Kein Bild? Öffne das LIVE direkt auf TikTok.</p>'+liveLink(external,p.handle)+
   '<iframe title="Test der LIVE-Ansicht" src="'+esc(url)+'" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin" allowfullscreen></iframe>'+
   btn('profile','Zurück zum Profil','restore')+'</div>';
}
const styles=":host{display:block;color:#171824;font:16px/1.4 DM,system-ui,sans-serif;--accent:#6045d9;--lav:#f0edff;--dim:#676b7c;--bd:#e4e6ed;--bg:#f7f8fb;--side:222px;--pad:clamp(24px,3vw,58px)}\n*{box-sizing:border-box} .shell{background:var(--bg);min-height:100dvh}button,input,textarea,select{font:inherit;color:inherit}button,select{cursor:pointer} button,a,.filter,.search,.sort,.right,.market,.switch,.tools,.heading,.crumb,.facts,.viewer,.badges,.watch,.live,.row,.person,.stat,.pages,.modalbar,.history,.history b,.section,.line,.account,.bigperson,.highlight,.tabs,.slot,.hero span,header,nav{display:flex;align-items:center;gap:8px}button{justify-content:center;border:none;background:none;padding:0;transition:background .15s,transform .15s;color:inherit}button:active{transform:scale(.97)}button:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #8681ff;outline-offset:-3px}svg{flex:none}small,.sub{font-size:14px;color:var(--dim)}small,strong{display:block}h1,h2,h3,p{margin:0}h1{font-size:clamp(28px,2.4vw,36px);line-height:1.16;letter-spacing:-.05em}h2{font-size:21px;letter-spacing:-.04em;margin:24px 0 12px}h3{margin:26px 0 4px}p{margin:16px 0;line-height:1.65}aside{width:var(--side);position:fixed;inset:0 auto 0 0;background:white;display:flex;flex-direction:column;border-right:1px solid var(--bd);padding:30px 16px 18px;overflow:auto}aside>small{font-size:12px;letter-spacing:.11em;font-weight:700;margin:34px 14px 14px;color:#8b8e9b}.brand{margin:0 12px 37px;display:inline-flex;flex-direction:column;align-items:start;gap:4px}.brand strong{font-size:34px;line-height:.95;letter-spacing:-.08em;color:#151523}.brand svg{margin-left:3px;vertical-align:top}.brand small{font-size:10px;font-weight:bold;letter-spacing:.18em;color:#545665}.navset{display:grid;gap:5px}.navitem{font-size:15px;letter-spacing:-.02em;color:#555969;height:46px;justify-content:start;padding:0 13px;border-radius:11px;gap:11px}.navitem.on,nav .on{background:var(--lav);color:var(--accent);font-weight:bold}.num{font-size:13px;border-radius:7px;background:#edf0f6;padding:2px 6px;margin-left:auto}.on .num{background:#e2dbff}.account{border-top:1px solid var(--bd);margin-top:auto;padding:21px 10px 0;gap:11px}.account b{border-radius:50%;background:#272437;color:#fff;display:grid;place-items:center;width:39px;height:39px}.account small{font-size:13px}\n.main{margin-left:var(--side)}header{height:74px;padding:0 var(--pad);background:white;justify-content:space-between;border-bottom:1px solid var(--bd)}.crumb{color:var(--dim);font-size:14px}.crumb strong{color:#2c2d3b}header .brand,nav{display:none}.right{gap:18px}.market,.switch{padding:4px;border-radius:12px;background:#f0f1f5;gap:2px}.market button,.switch button{padding:0 12px;border-radius:9px;height:33px;font-size:14px;font-weight:bold;color:#666c7a}.switch button{padding:0 10px}.market .on,.switch .on{background:white;color:#1c1c2a;box-shadow:0 1px 5px #1c234019}.flag{width:18px;height:13px;border-radius:3px;box-shadow:inset 0 0 0 1px #0001}.DE{background:linear-gradient(#181818 33%,#df2831 33% 66%,#ffcc39 66%)}.FR{background:linear-gradient(90deg,#1d43a1 33%,white 33% 66%,#ed384b 66%)}.demo{color:#6b6d7f;font-size:13px;border-bottom:1px dotted}.bell{position:relative;width:38px;height:38px;border-radius:10px}.dot:after{content:'';position:absolute;top:6px;right:7px;width:7px;height:7px;border-radius:50%;background:#fc3d64;border:1.5px solid white}\n#body{padding:30px var(--pad) 50px;max-width:1710px;margin:auto}.heading{gap:14px;justify-content:space-between}.sub{margin-top:7px}.pill{margin-right:auto;display:inline-flex;align-items:center;gap:6px;background:#ffe8ef;color:#d92150;font-weight:bold;font-size:14px;border-radius:20px;padding:5px 11px}.red,.live i{display:inline-block;width:7px;height:7px;background:#f5335b;border-radius:50%;vertical-align:middle}.tools{margin:24px 0 19px;gap:12px}.grow{flex:1}.filter,.search,.sort,.square{background:white;border:1px solid #dfe1ea;border-radius:11px;height:43px;padding:0 14px;font-size:14px;box-shadow:0 1px 2px #11223a04}.search{color:#868b9b;width:min(28%,300px);gap:10px}.search input{padding:0;color:#242837;width:100%;border:0;outline:0;min-width:0;background:transparent}.search:focus-within{border-color:var(--accent)}.filter svg{color:#a67614}.filter b{font-size:12px;padding:1px 6px;border-radius:6px;background:#fff2cb;color:#886415}.filter.chosen{background:#fff5d8;border-color:#dda943}.sort{position:relative;padding:0}.sort svg{position:absolute;pointer-events:none;left:12px}.sort svg:last-child{left:auto;right:11px}.sort select{appearance:none;padding:0 32px 0 37px;border:none;background:none;height:100%;border-radius:10px}.switch .on{color:var(--accent)}.tools .switch{background:#e9eaf1}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}.grid article,.rows,.kpis,.empty{background:white;border-radius:18px;box-shadow:0 3px 9px #20243b06,0 1px 3px #20243b06;border:1px solid #e6e7ed;overflow:hidden}.grid article{align-self:start;transition:box-shadow .2s}\n.cover{width:100%;position:relative;display:block;aspect-ratio: .9;overflow:hidden;background:#272338;text-align:left;color:white}.portrait,.shade{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}.portrait{background-image:var(--sheet);background-size:400% 300%;background-position:var(--x) var(--y);transform:scale(1.02);transition:transform .35s}.cover .portrait{height:120%;top:-5%}.placeholder{background:linear-gradient(155deg,#9598bb,#443f60);display:grid;place-items:center;font-size:1.15em;color:white}.shade{background:linear-gradient(#05071b3d,transparent 30%,transparent 42%,#05061744 60%,#050514e6 100%)}.badges,.cardtext{position:absolute;left:14px;right:14px}.badges{top:14px;justify-content:space-between}.viewer,.live,.watch{height:25px;border-radius:7px;padding:0 8px;gap:5px;font-size:13px;font-weight:bold;line-height:1}.viewer{background:#07081885;backdrop-filter:blur(10px)}.live{background:#fa3057;font-size:12px;letter-spacing:.035em}.live i{background:white;width:6px;height:6px}.cardtext{bottom:15px}.cardtext strong{font-size:clamp(19px,1.42vw,25px);letter-spacing:-.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 5px #16192733}.facts{font-size:14px;margin-top:5px;gap:5px}.facts em{width:1px;height:12px;background:#ffffff63;margin:0 5px}.watch{width:fit-content;background:#ffedbb;color:#563908;font-size:12px;height:23px;margin-bottom:5px;max-width:100%;overflow:hidden}.watch svg{fill:#df9e16;stroke:#9b6804}.decisions{display:grid;grid-template-columns:1fr 36px 1fr;gap:6px;align-items:center;padding:10px}.decisions button,.restore{border-radius:10px;font-size:14px;font-weight:bold;min-height:40px;gap:5px}.no{background:#fff0f2;color:#d02a47}.yes{background:#e4f8ef;color:#05734f}.info{color:#72778a}.blocked{font-size:12px;text-align:center;color:#6b6d7f}.wide{grid-template-columns:1fr 1fr;padding:0}.wide button{min-height:46px}.restore{padding:0 10px;color:var(--accent);background:var(--lav)}\n.rows{padding:0 17px}.row,.history,.slot{min-height:74px;justify-content:space-between}.rows>:not(:last-child),.history,.slot,.line:not(:last-child){border-bottom:1px solid #ebeef3}.person,.line{text-align:left;justify-content:start;flex:1;min-width:0;gap:13px}.person>div{min-width:0}.person strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.person small,.line small{margin-top:3px}.person small{font-size:13px}.green{color:#067952}.avatar{position:relative;overflow:hidden;flex:none;width:44px;height:44px;border-radius:50%;background:#ebe9ff}.avatar .portrait{height:133%;top:-10%}.stat{gap:5px;font-size:14px;font-weight:bold;margin-left:auto}.row>.decisions{width:246px}.row>button:last-child{min-width:42px;min-height:42px}.empty{display:grid;justify-items:center;gap:18px;padding:50px 12px}.primary{padding:12px 19px;background:var(--accent);color:white;border-radius:12px;font-weight:bold}.pages,.tabs{justify-content:center;gap:15px;margin-top:20px}.tabs{justify-content:start;gap:22px;border-bottom:1px solid var(--bd)}.tabs button{padding:10px 0;color:var(--dim);border-bottom:2px solid transparent;font-size:14px}.tabs .on{color:var(--accent);border-color:currentColor}.square{padding:0;width:42px}\ndialog{position:fixed;inset:0 0 0 auto;margin:0;padding:24px;width:min(100%,440px);height:100dvh;max-height:100dvh;max-width:100%;border:0;background:white;color:inherit;overscroll-behavior:contain;box-shadow:-10px 0 44px #14172e17}dialog::backdrop{background:#15152873;backdrop-filter:blur(3px)}.modalbar,.section{justify-content:space-between}.modalbar h2,.section h2,.bigperson h2{margin:0}.bigperson{margin:20px 0 15px;gap:14px;overflow-wrap:anywhere}.bigperson .avatar{width:68px;height:68px}.stats,.kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px 4px;padding:18px;background:var(--bg);border-radius:15px;margin:18px 0}.stats strong,.kpis strong{font-size:19px;margin-top:4px;letter-spacing:-.035em}.stats small{font-size:13px}.highlight{padding:14px;gap:12px;background:#fff6dd;color:#7e560d;border-radius:14px}.history{font-size:14px;min-height:46px}.foot{position:sticky;bottom:-24px;background:white;padding:16px 0 calc(16px + env(safe-area-inset-bottom))}.foot small{margin-top:10px;font-size:13px}.foot button.restore{width:100%}.line{width:100%;padding:18px 0}.line>svg:last-child{margin-left:auto;color:var(--dim)}.line>svg:first-child,a,.link{color:var(--accent)}.slot input,textarea{border-radius:10px;border:1px solid var(--bd);padding:10px;background:var(--bg)}textarea{width:100%;height:220px;margin:16px 0}.slot{min-height:60px}form .primary{margin-top:20px;width:100%}.toast{position:fixed;bottom:30px;left:50%;transform:translateX(-50%);background:#201f2d;color:white;padding:14px 18px;border-radius:13px;font-size:14px;width:max-content;max-width:95%;box-shadow:0 6px 25px #20243b30;z-index:5}.toast button{color:#dbd1ff;font-weight:bold;display:inline-flex;margin-left:12px}.today,.columns{display:grid;grid-template-columns:1.12fr 1fr;gap:18px}.today{margin-top:24px}.hero{background:radial-gradient(ellipse at 99% 10%,#8768f9,transparent 65%),linear-gradient(135deg,#242039,#492da0);color:white;border-radius:18px;padding:25px;display:flex;flex-direction:column;justify-content:space-between;gap:12px}.hero strong{font-size:40px;letter-spacing:-.055em}.hero span:last-child{font-size:14px;color:#e5ddff}.kpis{background:white;margin:0;grid-template-columns:1fr 1fr;padding:22px}.kpis strong{font-size:23px}.section{margin:28px 0 14px}.link{font-weight:bold;font-size:14px}.columns>div{min-width:0}\n@media(hover:hover){.navitem:not(.on):hover,.line:hover,.info:hover,.bell:hover,.square:hover{background:#f5f5fa}.no:hover{background:#ffdae2}.yes:hover{background:#b4f4d7}.cover:hover .portrait{transform:scale(1.055)}article:hover{box-shadow:0 8px 22px #20243b14}}\n@media(min-width:1650px){.grid{grid-template-columns:repeat(5,minmax(0,1fr))}}\n@media(max-width:1260px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}:host{--side:206px;--pad:24px}.navitem{padding:0 8px}.columns{grid-template-columns:1fr 1fr}.row{gap:5px}.columns .row>button:last-child{min-width:20px}}\n@media(max-width:995px){aside,.crumb{display:none}.main{margin:0}header .brand{display:flex;margin:0;gap:2px}.brand strong{font-size:26px}.brand svg{width:16px;height:16px}.brand small{font-size:8px}header{height:65px}nav{display:flex;justify-content:space-evenly;position:fixed;bottom:0;left:0;right:0;background:white;z-index:4;border-top:1px solid var(--bd);padding:5px 0 calc(5px + env(safe-area-inset-bottom));gap:0}nav button{flex-direction:column;gap:4px;min-width:19%;height:55px;font-size:12px;color:#616677}nav .on{background:white}.toast{bottom:calc(78px + env(safe-area-inset-bottom))}#body{padding-bottom:calc(95px + env(safe-area-inset-bottom))}.decisions:not(.wide) span{display:none}}\n@media(max-width:740px){:host{--pad:16px}#body{padding-top:21px}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}.tools{gap:8px;flex-wrap:wrap;margin:17px 0 14px}.grow{display:none}.filter,.search,.sort{height:41px}.search{flex:1;min-width:120px;padding:0 10px;gap:6px}.search input{font-size:16px}.search input::placeholder{font-size:14px}.sort select{padding:0;width:40px;opacity:0}.sort svg{left:10px}.sort svg:last-child{display:none}.tools .switch{display:none}.filter{padding:0 11px;font-size:13px;gap:5px}.sub{font-size:13px}.cardtext,.badges{left:10px;right:10px}.badges{top:10px}.cardtext{bottom:10px}.viewer,.live{font-size:12px;height:22px;padding:0 6px;gap:4px}.facts{font-size:13px;gap:4px;margin-top:3px}.facts em{margin:0 2px}.cardtext strong{font-size:17px}.watch{font-size:12px;margin-bottom:4px;height:21px;padding:0 6px}.cover{aspect-ratio:.77}.cover .portrait{height:101%;top:0}.decisions:not(.wide){padding:6px;gap:3px;grid-template-columns:1fr 35px 1fr}.decisions:not(.wide) button{min-height:41px}.grid article{border-radius:15px}.right{gap:12px}.market button{padding:0 9px}.heading{gap:10px}.pill{padding:4px 9px;font-size:13px}.columns{display:flex;flex-direction:column-reverse;gap:0}.today{grid-template-columns:1fr;gap:10px;margin-top:16px}.kpis{grid-template-columns:repeat(4,1fr);padding:14px 9px;gap:4px;text-align:center}.kpis small{font-size:12px}.kpis strong{font-size:16px}.hero{padding:17px;gap:5px}.hero strong{font-size:34px}.section{margin:18px 0 10px}.line{padding:13px 0}.rows{padding:0 10px}.row{gap:4px;min-height:66px}.row>.decisions:not(.wide){width:126px;padding:0;gap:3px}.row>.decisions .info{display:none}.row>.decisions:not(.wide){grid-template-columns:1fr 1fr;width:90px}.row:has(.decisions) .stat,.row:has(.restore) .stat{display:none}.row>.restore{font-size:13px;padding:0 6px}.person{gap:8px}.person strong{font-size:14px}.person small{font-size:12px}.avatar{width:36px;height:36px}.row>button:last-child{min-width:22px}.heading .filter{padding:0 8px}.row .blocked{font-size:10px}.heading h1{font-size:26px}.tabs{gap:15px}.tabs button{gap:5px}dialog{padding:19px}.foot{bottom:-19px}}\n@media(max-width:390px){:host{--pad:11px}.right{gap:7px}.grid{gap:9px}.facts{font-size:12px}.cardtext strong{font-size:16px}.heading h1{font-size:24px}.heading .filter svg,.filter b,.market .flag{display:none}.market button{padding:0 10px}.search{min-width:90px}.search input::placeholder{font-size:13px}.cardtext,.badges{left:7px;right:7px}.cover{aspect-ratio:.74}.decisions:not(.wide){padding:4px}.facts svg{width:14px}.row:has(.decisions) .avatar{display:none}.stats{padding:10px}}\n@media(prefers-reduced-motion:reduce){*{transition:none!important}}\n.navitem{white-space:nowrap;gap:8px;padding:0 10px}.navitem .num{font-size:12px;padding:2px 5px}.cover .portrait{object-fit:cover}.cover img.portrait{height:100%;top:0;background:none}.cover .preview{position:absolute;inset:0;pointer-events:none}.preview video,#preview video{width:100%;height:100%;object-fit:cover}.missing{background:#27283aca;color:white;position:absolute;top:50%;left:50%;translate:-50% -50%;padding:5px 10px;white-space:nowrap;font-size:13px;border-radius:8px}.livepic{display:none}.cover:has(.preview video) .missing{display:none}.foot{padding-bottom:calc(20px + env(safe-area-inset-bottom))}.sub{line-height:1.55}.stats div{min-width:0;overflow-wrap:anywhere}.row .decisions:not(.wide){flex-shrink:0}.row .restore{flex-shrink:0}.hero .spark{width:100%}.flag{flex-shrink:0}\n@media(min-width:996px) and (max-width:1260px){.navitem{font-size:14px;padding:0 7px}}\n@media(max-width:740px){.sort:focus-within{border-color:var(--accent)}.tools .filter{flex-shrink:0}.sub{font-size:13px}.today+.columns .line{padding:10px 0}.today+.columns .line small{font-size:13px}.today+.columns .section{margin-top:16px}.heading .filter{height:38px}.tabs{margin-top:14px}.tools{margin-top:14px}.row .avatar{display:block}.row .blocked{font-size:11px}.row:has(.blocked) .decisions{width:102px}.row:has(.blocked) .blocked{font-size:11px}.cardtext .facts{white-space:nowrap}.slot input{min-width:124px}}\n\n/* ZOE-Patch P2/P3 (Aura, 19.12.2026): Original-Logo und Hinweiszeile */\n.brand.logo{flex-direction:row;align-items:center;gap:10px}.brand.logo img{width:44px;height:44px;border-radius:50%;flex:none}.brand.logo span{display:flex;flex-direction:column;gap:2px}.brand.logo strong{font-size:22px;letter-spacing:.02em}\n#notice{margin:12px var(--pad) 0;padding:10px 14px;border-radius:12px;background:#fff6dd;color:#6b4a0b;font-size:13px;line-height:1.5;overflow-wrap:anywhere}#notice:empty{display:none}\n@media(max-width:995px){.brand.logo img{width:34px;height:34px}.brand.logo strong{font-size:17px}.brand.logo small{font-size:7px}}\n@media(max-width:390px){.brand.logo span{display:none}}\n/* ZOE-Patch P6: veralteter Stand */\n#stale{margin:12px var(--pad) 0;padding:10px 14px;border-radius:12px;background:#ffe8ef;color:#a3122f;font-size:13px;font-weight:bold;line-height:1.5;overflow-wrap:anywhere}#stale:empty{display:none}.stale .live{background:#7b7f90}.stale .pill{background:#eceef3;color:#5b5f70}\n/* Integration 1.4: klickbarer Zaehler \"Jetzt LIVE\" aus Paket 1.3. Farben und Modus kommen aus theme.css/design-1.1.css (ZOE 1.1). */\n.shell .open-team{display:block;width:100%;text-align:left;color:inherit}\n.shell .open-team small,.shell .open-team strong{display:block}\n\n/* LIVE-Scouting 1.9 */\n#notice summary{cursor:pointer;font-weight:600}\n.scope{display:flex;align-items:center;gap:12px 30px;flex-wrap:wrap;margin:15px 0 7px}\n.scope strong,.scope small{display:block;font-variant-numeric:tabular-nums}\n.scope strong{font-size:20px;line-height:1.45}\n.scope .square{margin-left:auto}\n.scope-note{display:block;line-height:1.45}\n.side-live{display:block;margin:0 auto 9px;color:var(--ink);font-size:13px;min-height:36px;text-decoration:underline}\n@media(max-width:740px){.scope{gap:7px 14px}.scope small{font-size:12px}.scope strong{font-size:17px}.side-live{display:none}.grid .ttlink{min-height:44px;text-align:center}}\n.invite-tag{display:inline-flex;align-items:center;margin:2px 0 5px;padding:3px 8px;border-radius:20px;font-size:12px;line-height:1.3;font-weight:700;color:#17233a;background:#e8eef6;letter-spacing:0}\n.invite-tag.premium{color:#4a3104;background:#ffe1a0}\n.invite-info{display:flex;align-items:center;justify-content:space-between;margin:15px 0 3px;gap:8px;font-size:14px;font-weight:600}\n.cardtext .invite-tag{margin-right:5px}\n\n\n/* Supporter 1.4 (Aura, 20.12.2026): Profilblock und Filterdialog */\n.support{display:grid;gap:8px;margin:8px 0 4px}.support h4{margin:12px 0 2px;font-size:14px}.supline{display:grid;gap:2px;padding:9px 11px;border:1px solid var(--bd,#e6e7ed);border-radius:11px;background:var(--surface,#fff)}.supline strong{font-size:14px;overflow-wrap:anywhere}.supline small,.support small{font-size:13px;overflow-wrap:anywhere}.supnote{color:var(--dim,#72778a)}.supopts{display:grid;gap:6px}.supopt{justify-content:start;text-align:left;min-height:44px;padding:0 14px;border-radius:11px;border:1px solid #dfe1ea;background:var(--surface,#fff);font-size:14px}.supopt.on{border-color:#dda943;background:#fff5d8;color:#563908;font-weight:bold}\n\n/* Abgleich 1.7: Empfaengerhistorie */\n.suprec summary{cursor:pointer;font-size:13px;margin-top:4px}.suprec small{display:block;padding-left:8px}\n\n/* ZOE 1.1 · Design-Anpassung (Aura, 19.12.2026), geladen NACH ui.css und VOR theme.css.\n   Alle Farben laufen über die Variablen aus theme.css (data-zoe-market / data-zoe-theme\n   am .shell). Alte feste Werte (Lila, Weiß) werden hier überschrieben.\n   Maße laut Übergabe: 14 px Außenabstand, 10 px Lücke, Karten 14–18 px Radius,\n   Bedienflächen mindestens 44 px, DM Sans. */\n:host{font-family:DM,\"DM Sans\",system-ui,sans-serif}\n.shell{--lav:var(--tint);--dim:var(--sub);--bd:var(--line);background:var(--bg);color:var(--ink)}\naside,header,nav,dialog,.foot{background:var(--surface);border-color:var(--line)}\naside>small{color:var(--sub)}\n.navitem{color:var(--sub)}.navitem.on,nav .on{background:var(--tint);color:var(--accent)}\nnav .on{background:transparent}\n.num{background:color-mix(in srgb,var(--ink) 8%,transparent)}.on .num{background:color-mix(in srgb,var(--accent) 18%,transparent)}\n.account{border-color:var(--line)}\n.crumb strong{color:var(--ink)}\n.market,.switch{background:var(--bg);border:1px solid var(--line)}\n.market button,.switch button{color:var(--sub);min-height:40px}\n.market .on,.switch .on{background:var(--tint);color:var(--accent);box-shadow:none}\n.tools .switch{background:var(--bg)}\n.filter,.search,.sort,.square{background:var(--surface);border-color:var(--line);color:var(--sub);min-height:44px}\n.search input{color:var(--ink)}\n.filter svg{color:var(--detail)}.filter b{background:var(--tint);color:var(--accent)}.filter.chosen{background:var(--tint);border-color:var(--accent)}\n.grid article,.rows,.kpis,.empty{background:var(--surface);border-color:var(--line);box-shadow:none}\n.rows>:not(:last-child),.history,.slot,.line:not(:last-child){border-color:var(--line)}\n.pill{background:color-mix(in srgb,var(--hot) 14%,var(--surface));color:var(--hot)}\n.no{background:color-mix(in srgb,var(--hot) 12%,var(--surface));color:var(--hot)}\n.yes{background:color-mix(in srgb,var(--positive) 14%,var(--surface));color:var(--positive)}\n.green{color:var(--positive)}\n.info,.blocked{color:var(--sub)}\n.decisions button,.restore{min-height:44px}\n.restore{color:var(--accent);background:var(--tint)}\n.primary{background:var(--fill);color:var(--onfill)}\n.link,.line>svg:first-child,a{color:var(--accent)}\na{text-decoration:none}a.navitem{color:var(--sub)}a.line{text-decoration:none}\n.line{color:var(--ink)}.line small{color:var(--sub)}\n.highlight{background:var(--tint);color:var(--ink)}\n.stats{background:var(--bg)}\n.slot input,textarea{background:var(--bg);border-color:var(--line);color:var(--ink)}\n.avatar{background:var(--tint)}\n.tabs{border-color:var(--line)}\n#notice{background:var(--tint);color:var(--ink)}\n#stale{background:color-mix(in srgb,var(--hot) 14%,var(--surface));color:var(--hot)}\n.stale .pill{background:var(--bg);color:var(--sub)}\n@media(hover:hover){.navitem:not(.on):hover,.line:hover,.info:hover,.bell:hover,.square:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}.no:hover{background:color-mix(in srgb,var(--hot) 22%,var(--surface))}.yes:hover{background:color-mix(in srgb,var(--positive) 24%,var(--surface))}}\n\n/* Marke: eine Stelle, Originalbild 60 × 60 (theme.css), Name daneben */\n.brand.zoe{flex-direction:row;align-items:center;gap:10px;margin:0 6px 28px;min-width:0}\n.brand.zoe span{display:flex;flex-direction:column;min-width:0}\n.brand.zoe strong{font-size:17px;line-height:1.2;letter-spacing:-.01em;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.brand.zoe small{font-size:13px;font-weight:400;letter-spacing:0;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.zoe-brand{border-radius:6px}\n.zoe-brand[data-failed]{visibility:hidden}\naside .brand.zoe strong{white-space:normal}\n\n/* Kopfzeile: Markenstreifen DE Gold, FR Blau-Weiß-Rot */\nheader{position:relative;border-bottom:0}\nheader::after{content:\"\";position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--fill)}\n[data-zoe-market=\"FR\"] header::after{background:linear-gradient(90deg,var(--fill) 0 33.4%,#fff 33.4% 66.6%,var(--detail) 66.6%)}\n.bell{width:44px;height:44px}\n.dot:after{border-color:var(--surface)}\n\n/* Darstellung unter Mehr */\n.modes{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}\n.modes button{min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--surface);font-weight:bold;color:var(--ink)}\n.modes button[aria-pressed=\"true\"]{background:var(--fill);color:var(--onfill);border-color:var(--fill)}\n\n/* Heute: Tageszahlen + Fokus links, Jetzt live rechts */\n.day{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:22px;margin-top:20px;align-items:start}\n.daycol{min-width:0}\n.daycol>.section:first-child{margin-top:0}\n.hero{background:linear-gradient(135deg,var(--fill),color-mix(in srgb,var(--fill) 76%,#000));color:var(--onfill);border-radius:18px;padding:22px}\n.hero span:last-child{color:inherit;opacity:.86}\n.hero strong{font-size:44px}\n.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));text-align:center;margin-top:12px;padding:16px 8px;gap:4px;border-radius:16px}\n.kpis small{color:var(--sub)}.kpis strong{font-size:22px}\n\n/* Raster: 3–6 Spalten je nach Breite */\n@media(min-width:2000px){.grid{grid-template-columns:repeat(6,minmax(0,1fr))}}\n.grid article{border-radius:16px}\n\n/* Mobil: eine kompakte Leiste oben, fünf Ziele unten */\n@media(max-width:995px){\n header{height:auto;min-height:76px;padding:8px 14px;gap:10px}\n header .brand.zoe{display:flex;margin:0;flex:1;min-width:0}\n nav{background:var(--surface);border-color:var(--line)}\n nav button{color:var(--sub);min-height:55px}\n nav .on{color:var(--accent);background:transparent}\n .right{gap:8px;flex:none}\n .market button{padding:0 10px;height:44px}\n #notice,#stale{margin:10px 14px 0}\n}\n@media(max-width:995px) and (min-width:741px){.day{grid-template-columns:1fr 1fr}}\n@media(max-width:740px){\n :host{--pad:14px}\n .grid{gap:10px}\n .day{grid-template-columns:1fr;gap:0;margin-top:14px}\n .kpis{padding:12px 6px}.kpis strong{font-size:17px}\n .hero{padding:17px}.hero strong{font-size:36px}\n .decisions:not(.wide) button{min-height:44px}\n}\n@media(max-width:390px){\n .brand.zoe small{display:none}\n .brand.zoe strong{font-size:15px}\n .market button{padding:0 8px}\n .right{gap:4px}\n}\n\n/* ZOE 1.5 · Flaggen-Umschalter oben rechts (zoe.js und scout-1.1.js) und Marke ohne Rahmen */\n.market.flags{display:flex;gap:4px;padding:3px;border-radius:12px}\n.market .flag{display:grid;place-items:center;min-width:44px;min-height:44px;height:44px;padding:0 8px;border-radius:9px;background:transparent;border:2px solid transparent}\n.market .flag svg{display:block;border-radius:3px;box-shadow:0 0 0 1px color-mix(in srgb,var(--ink) 22%,transparent)}\n.market .flag:not(.on) svg{opacity:.55}\n.market .flag.on{background:var(--tint);border-color:var(--accent)}\n.market .flag:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.zoe-brand{border-radius:0;background:transparent;object-fit:contain}\n@media(max-width:390px){.market .flag{min-width:44px;padding:0 6px}}\n\n/* ZOE 1.4 · Dashboard Heute (Agent 01, 20.12.2026). Geladen nach design-1.1.css, vor theme.css.\n   Nur Variablen aus theme.css, keine festen Farben außer der Prognose-Strichlinie. */\n.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:10px}\n.tile{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:3px;min-width:0}\n.tile>small:first-child{color:var(--sub);font-size:13px}\n.tile strong{font-size:24px;line-height:1.15;letter-spacing:-.01em;color:var(--ink);overflow-wrap:anywhere}\n.tile.miss strong{color:var(--sub)}\n.tile .why,.why{color:var(--sub);font-size:12px;line-height:1.35}\n.tags{display:flex;gap:4px;flex-wrap:wrap}\n.kind{font-style:normal;font-size:11px;font-weight:700;letter-spacing:.02em;padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--ink) 8%,transparent);color:var(--sub)}\n.hero .kind{background:color-mix(in srgb,var(--onfill) 20%,transparent);color:inherit;margin-left:6px}\n.k-ist{background:var(--tint);color:var(--accent)}\n.k-prognose{background:transparent;border:1px dashed var(--sub);color:var(--ink)}\n.k-bezug{background:color-mix(in srgb,var(--ink) 6%,transparent)}\n.k-round{background:color-mix(in srgb,var(--hot) 12%,var(--surface));color:var(--hot)}\n.k-zero{background:color-mix(in srgb,var(--positive) 14%,var(--surface));color:var(--positive)}\n.srcline{margin-top:10px;font-size:13px;color:var(--sub);padding:8px 12px;border-radius:12px;background:var(--surface);border:1px solid var(--line)}\n.srcline.old{background:color-mix(in srgb,var(--hot) 10%,var(--surface));color:var(--hot);border-color:transparent}\n.pots{background:var(--surface);border:1px solid var(--line);border-radius:16px;overflow:hidden;margin-bottom:8px}\n.pots>div{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr);gap:8px;padding:12px 14px;align-items:center;font-variant-numeric:tabular-nums}\n.pots>div:not(:last-child){border-bottom:1px solid var(--line)}\n.pots>div>span:not(:first-child){text-align:right}\n.pothead{font-size:12px;color:var(--sub);font-weight:700;text-transform:uppercase;letter-spacing:.04em}\n.pots .prog{color:var(--sub)}\n.potsum{font-weight:700}.potsum .prog{color:var(--ink)}\n@media(max-width:740px){\n .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}\n .tile{padding:10px 12px}.tile strong{font-size:20px}\n .pots>div{padding:11px 12px;font-size:14px}\n}\n.pots .why{display:block;font-weight:400}\nbutton.tile{font:inherit;text-align:left;cursor:pointer;min-height:44px}\nbutton.tile:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n/* ZOE 1.5 · Burger links oben (immer sichtbar, 44 px) und Logo als Knopf zum Dashboard */\nheader .burger{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink);margin-right:4px}\nheader .burger:focus-visible,.brand.home:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.brand.home{background:transparent;border:0;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer}\n@media(min-width:996px){header .burger{display:none}}\n.loading{color:var(--sub);padding:12px 0}\n\n/* ZOE 1.6.3 · Aura-Historie: aufklappbar, mobil erst Ist-Werte */\n.hist{margin-top:10px;border:1px solid var(--line);border-radius:14px;background:var(--surface);padding:0 12px 10px}\n.hist>summary{display:flex;flex-direction:column;gap:2px;min-height:44px;justify-content:center;padding:10px 0;cursor:pointer;list-style:none;font-weight:700;color:var(--ink)}\n.hist>summary::-webkit-details-marker{display:none}\n.hist>summary small{font-weight:400;color:var(--sub)}\n.hist .pots{margin:6px 0}\n.hist>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n\n.creator-detail {font-variant-numeric:tabular-nums;overflow-wrap:anywhere}\n.creator-detail dl {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:14px;background:var(--bg);border-radius:14px}\n.creator-detail dt,.creator-detail p {font-size:13px;color:var(--sub)}\n.creator-detail dd {margin:3px 0 0;font-weight:700}\n.creator-detail ul {margin:6px 0;padding:0;list-style:none}\n.creator-detail li {padding:10px 0;border-bottom:1px solid var(--line);font-size:14px}\n.creator-detail li>div {display:flex;align-items:baseline;justify-content:space-between;gap:4px;flex-wrap:wrap}\n.creator-detail li span {color:var(--accent);font-size:12px}\n.creator-detail small {display:block;margin:4px 0;font-size:13px}\n.creator-detail summary {cursor:pointer;padding:12px 0;color:var(--accent)}\n/* ZOE 1.6: Link LIVE auf TikTok in der Kachel (Einbetten blockiert) */\n.ttlink{display:flex;align-items:center;justify-content:center;gap:5px;min-height:40px;padding:0 10px 10px;font-size:13px;font-weight:bold;color:var(--accent)}\n/* B3: einklappbare Diagnose im Hinweis */\n.more-notice{margin-top:6px}.more-notice summary{cursor:pointer;font-weight:bold;min-height:32px;display:flex;align-items:center}\n\n/* Meine Creator 1.4 (Aura, 20.12.2026): Tabelle eigener LIVEs, Listenzustand, Backstage-Panel */\n.ownlist{display:grid;gap:3px;padding:11px 14px;border-radius:12px;margin:0 0 12px;border:1px solid}.ownlist.ok{background:#e9f8f0;border-color:#a8e0c5;color:#0d5b3c}.ownlist.warn{background:#fff4dc;border-color:#e9c46a;color:#6b4a05}.ownlist small{font-size:13px;color:inherit}\n.ownrows{display:grid;gap:10px}.ownrow{display:grid;grid-template-columns:minmax(150px,1.2fr) 3fr auto;gap:12px;align-items:center;padding:12px 14px;border-radius:14px;border:1px solid var(--bd,#e6e7ed);background:var(--surface,#fff)}\n.owncells{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.owncell{display:grid;gap:1px;min-width:0}.owncell small{font-size:12px;color:var(--dim,#72778a)}.owncell strong{display:flex;align-items:center;gap:4px;font-size:15px}.ownnote{font-size:11.5px;line-height:1.3;color:var(--dim,#72778a);overflow-wrap:anywhere}\n.ownbs{min-height:40px;padding:0 12px;border-radius:10px;background:var(--lav,#efeaff);color:var(--accent,#5b4bdb);font-size:13px;font-weight:bold;gap:6px;white-space:nowrap}\ndialog.bsdialog{width:min(1200px,96vw);max-width:96vw}.bspanel{display:grid;gap:8px}.bsbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.bsbar .primary{min-height:44px;padding:0 16px}.bspanel iframe{display:block;width:100%;height:72dvh;border:0;border-radius:10px;background:#111}\n@media(max-width:740px){.ownrow{grid-template-columns:1fr;gap:8px}.owncells{grid-template-columns:repeat(2,minmax(0,1fr))}.ownbs{width:100%}dialog.bsdialog{width:100vw;max-width:100vw}.bspanel iframe{height:68dvh}}\n\n/* Pro Wrapper, im Shadow DOM am inneren Wurzelelement einbinden. */\n[data-zoe-theme]{--bg:#f6f7fa;--surface:#fff;--ink:#151619;--sub:#565b68;--line:#d8dce4;--hot:#b9233e;--positive:#087257;color:var(--ink);background:var(--bg);color-scheme:light}\n[data-zoe-market=\"DE\"]{--accent:#875608;--fill:#f1c35b;--onfill:#231909;--tint:#fff6df;--detail:#a96906}\n[data-zoe-market=\"FR\"]{--accent:#184fc0;--fill:#154abf;--onfill:#fff;--tint:#eef4ff;--detail:#c6273d}\n[data-zoe-theme=\"black\"]{--bg:#090a0d;--surface:#15161b;--ink:#f7f8fb;--sub:#babfcb;--line:#363943;--hot:#ff8195;--positive:#58dbb8;color-scheme:dark}\n[data-zoe-theme=\"black\"][data-zoe-market=\"DE\"]{--accent:#ffd479;--tint:#302718;--detail:#eeb851}\n[data-zoe-theme=\"black\"][data-zoe-market=\"FR\"]{--accent:#91b9ff;--fill:#8fb7ff;--onfill:#0a1a39;--tint:#152743;--detail:#ff7788}\n[data-zoe-theme] .zoe-brand{object-fit:contain;display:block;width:60px;height:60px;background:transparent;flex:none;filter:none;opacity:1;mix-blend-mode:normal}\n[data-zoe-theme] :focus-visible{outline:3px solid var(--accent);outline-offset:3px}\n\n/* Original-WebP vollständig auf dem Hintergrund des Motivs. Keine Bildmaske. */\n.shell .brand.zoe {\n  color:#fff; background:linear-gradient(100deg,#000 43%,#16161a);\n  border-radius:14px; padding:5px 9px 5px 5px; gap:9px;\n  justify-content:flex-start; text-align:left; flex-shrink:0;\n}\n.shell aside .brand.zoe{margin:0 0 22px; min-height:84px}\n.shell .brand.zoe .zoe-brand{width:72px;height:72px;object-fit:contain;flex:none}\n.shell .brand.zoe strong{display:flex;align-items:center;color:#fff;line-height:1.15;font-size:21px;letter-spacing:.01em}\n.shell .brand.zoe small{color:#e5e5ea;letter-spacing:0;font-size:13px;font-weight:500;line-height:1.45}\n.shell .brand.zoe .gold-star{display:block;width:.88em;height:.88em;margin:0 0 0 .16em;color:#edb938;fill:#edb938}\n.shell header .appearance,.shell header .menu-open{width:44px;height:44px;flex:none;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink)}\n.shell header .appearance svg{width:21px;height:21px}\n.shell .appearance[aria-pressed=false] .sun,.shell .appearance[aria-pressed=true] .moon{display:none}\n.shell header .appearance:hover,.shell header .menu-open:hover{background:var(--tint)}\n.shell header .menu-open{display:none}\n.shell header .right{gap:8px;margin-left:auto}\n@media(max-width:995px){\n .shell header{gap:8px;padding:8px 10px;justify-content:flex-start}\n .shell header .menu-open{display:flex}\n .shell header .brand.zoe{flex:0 1 auto;padding:3px 9px 3px 3px;gap:6px;border-radius:11px}\n .shell header .brand.zoe .zoe-brand{width:52px;height:52px}\n .shell header .brand.zoe strong{font-size:16px}\n .shell header .brand.zoe small{font-size:11px}\n .shell header .right{gap:4px}\n}\n@media(max-width:429px){\n .shell header{padding:7px 6px;gap:4px;min-height:68px}\n .shell header .brand.zoe{padding:0}\n .shell header .brand.zoe span{display:none}\n .shell header .brand.zoe .zoe-brand{width:50px;height:50px;border-radius:8px}\n .shell header .right{gap:2px}\n .shell header .right .demo{display:none}\n .shell header .market.flags{padding:0;gap:2px}\n .shell header .market .flag{width:44px;min-width:44px;padding:0}\n .shell header .bell{width:44px}\n}\n@media(max-width:319px){.shell header{flex-wrap:wrap}}\n@media(min-width:359px) and (max-width:429px){\n .shell header .brand.zoe span{display:flex;padding-right:6px}\n .shell header .brand.zoe strong{font-size:14px}\n .shell header .brand.zoe small{display:none}\n}\n\n@media(max-width:740px){.shell .tools{flex-wrap:wrap}.shell .tools .switch{display:flex}.shell .tools .switch button{min-width:44px;min-height:44px}}\n\n/* 1.6.2 · Mobile Navigation, iPhone mit und ohne Homescreen-Installation */\n:host{min-width:0;max-width:100%}\n.shell{--safe-t:env(safe-area-inset-top,0px);--safe-b:env(safe-area-inset-bottom,0px);--safe-l:env(safe-area-inset-left,0px);--safe-r:env(safe-area-inset-right,0px)}\n.shell .main,.shell .right,.shell .line div,.shell .navitem,.shell .navset,.shell .heading,.shell .person div{min-width:0}\n.shell .line div,.shell .navitem,.shell .heading h1,.shell .bigperson h2,.shell .person strong{overflow-wrap:anywhere;white-space:normal}\n.shell .navitem{height:auto;min-height:46px;line-height:1.2}\n.shell .navitem svg,.shell .line svg{flex:none}\n.shell .navitem .num{flex-shrink:0}\n.shell .heading{flex-wrap:wrap}\n.shell dialog{padding-top:calc(20px + var(--safe-t));padding-left:calc(18px + var(--safe-l));padding-right:calc(18px + var(--safe-r));padding-bottom:calc(18px + var(--safe-b));overflow-y:auto}\n.shell dialog .modalbar{position:sticky;top:calc(-20px - var(--safe-t));padding-top:var(--safe-t);margin-top:calc(0px - var(--safe-t));z-index:3;background:var(--surface)}\n.shell dialog .modalbar .square{width:44px;min-height:44px;flex-shrink:0}\n.shell dialog .foot{bottom:calc(-18px - var(--safe-b))}\n@media(max-width:995px){\n .shell .main{padding-left:var(--safe-l);padding-right:var(--safe-r)}\n .shell header{position:sticky;top:0;z-index:5;height:auto;padding-top:calc(8px + var(--safe-t));background:var(--surface)}\n .shell nav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));align-items:stretch;padding-left:var(--safe-l);padding-right:var(--safe-r)}\n .shell nav button{min-width:0;width:100%;padding:0 1px;line-height:1.15;letter-spacing:-.02em;font-size:clamp(10px,2.95vw,12px);white-space:normal;overflow-wrap:anywhere}\n .shell .tools .filter,.shell .tools .search,.shell .tools .sort{min-height:44px}\n .shell .tools .sort select{min-width:44px;font-size:16px}\n .shell .tools .switch button{padding-inline:7px;min-width:44px}\n .shell .tools .search input,.shell dialog input,.shell dialog textarea{font-size:16px}\n .shell .tabs{flex-wrap:wrap}\n .shell .tabs button{min-height:44px}\n .shell #body{scroll-margin-top:calc(84px + var(--safe-t))}\n}\n@media(max-width:440px){\n .shell .tools{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:7px}\n .shell .tools .grow{display:none}\n .shell .tools .search{grid-column:1/-1;width:100%;min-width:0}\n .shell .tools .filter{justify-self:start;max-width:100%}\n .shell .tools .sort{justify-self:end}\n .shell .tools .switch{justify-self:end}\n .shell .tools .switch button{padding-inline:4px}\n .shell .tools .filter b{display:none}\n .shell .section{flex-wrap:wrap}\n}\n@media(max-width:359px){\n .shell .tools .filter{font-size:12px;padding:0 5px}\n .shell nav button{font-size:10px}\n .shell .grid{grid-template-columns:minmax(0,1fr)}\n}\n@media(max-height:500px) and (orientation:landscape){\n .shell header{position:relative}\n}\n\n/* ZOE LIVE: primary link outside profile and decision buttons. */\n.shell .zoe-live-link{display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;background:var(--tint);color:var(--accent);font-weight:650;font-size:14px;text-decoration:none;padding:6px 4px;line-height:1.2}\n.shell .zoe-live-link:hover{text-decoration:underline}\n.shell dialog .zoe-live-link{border-radius:12px;margin:10px 0}\n.shell dialog.room-test-dialog{width:min(100%,760px)}\n.shell .room-test iframe{display:block;width:100%;height:62dvh;border:1px solid var(--line);border-radius:12px}\n.shell .room-test p{overflow-wrap:anywhere}\n.shell .room-help{font-size:14px;color:var(--sub)}\n\n.shell dialog.ib-dialog{width:min(100%,520px)}\n.ib [hidden]{display:none!important}\n.ib{color:var(--ink);font-size:15px;line-height:1.45}\n.ib button,.ib input[type=search],.ib textarea{border:1px solid var(--line);border-radius:11px;padding:9px 10px;min-height:44px;background:var(--surface);color:var(--ink);font-weight:550;min-width:0;font-size:14px}\n.ib button:disabled{opacity:.55;cursor:default}\n.ib button:not(:disabled):hover{border-color:var(--accent)}\n.ib .ib-cards,.ib .ib-download,.ib [aria-pressed=true]{background:var(--fill);color:var(--onfill);border-color:var(--fill)}\n.ib .ib-note{background:var(--tint);padding:12px 14px;border-radius:12px;font-size:13px}\n.ib-note b{display:block;color:var(--accent);margin-bottom:2px}\n.ib-totals{display:grid;grid-template-columns:repeat(4,1fr);margin:18px 0;text-align:center;font-size:12px;color:var(--sub)}\n.ib-totals div+div{border-left:1px solid var(--line)}\n.ib-totals strong{color:var(--ink);font-size:23px;display:block;font-variant-numeric:tabular-nums}\n.ib-import,.ib-source,.ib-actions,.ib-controls{display:flex;gap:8px}\n.ib-import button,.ib-source button,.ib-download,.ib-controls input{flex:1}\n.ib input[type=search],.ib textarea{font-size:16px;font-weight:400}\n.ib textarea{width:100%;margin:8px 0;min-height:68px;height:68px}\n.ib summary{cursor:pointer;font-weight:600;min-height:44px;color:var(--accent);padding-block:10px}\n.ib .ib-caption,.ib .ib-foot,.ib-row small,.ib-list p{font-size:13px;color:var(--sub);margin:6px 0}\n.ib-controls,.ib-actions{margin-top:16px}\n.ib-info{font-size:14px;font-weight:600;margin-top:8px}\n.ib-list p{padding:22px 0;text-align:center}\n.ib-row{display:flex;align-items:center;justify-content:space-between;padding:14px 0;border-bottom:1px solid var(--line);gap:10px;overflow-wrap:anywhere}\n.ib-row small{display:block;margin:2px 0 0}\n.ib-row span{font-size:12px;flex-shrink:0;background:var(--bg);color:var(--sub);padding:5px 8px;border-radius:9px;max-width:42%;text-align:center}\n.ib-row .ib-ok{color:var(--positive);font-weight:700}\n.ib-next{width:100%;margin-top:10px}\n@media(max-width:390px){.ib-totals{font-size:11px}.ib button{padding-inline:6px;font-size:13px}.ib-totals strong{font-size:20px}}\n";
// Pure local reconciliation. A handle never supplies a missing stable identity.
function zoeInboxEngine(market) {
  if (!['DE','FR'].includes(market)) throw Error('Land fehlt.');
  const sources = ['highlights','dardan'];
  const validID = id => typeof id === 'string' && /^[A-Za-z0-9_-]{6,160}$/.test(id);
  function handle(raw) {
    if (typeof raw !== 'string' || raw.length > 1024) return '';
    const match = raw.trim().match(/^(?:https:\/\/(?:www\.|m\.)?tiktok\.com\/@|@?)([a-z0-9_.]{1,24})(?:\/?(?:\?[^\s]*)?)?$/i);
    if (!match || match[1].endsWith('.') || match[1].includes('..')) return '';
    return match[1].toLowerCase();
  }
  let cards = [], master = null;
  function clean(r, ix, isMaster) {
    const name=handle(r?.handle);
    if (!name || r.market !== market || (isMaster && !validID(r.sec_uid))
      || (r.sec_uid != null && !validID(r.sec_uid)) || (!isMaster && !sources.includes(r.source)))
      throw Error('Eintrag '+(ix+1)+' prüfen. Land, Profil, Quelle oder stabile ID ungültig.');
    return {market, handle:name, sec_uid:r.sec_uid??null, ...(isMaster?{}:{source:r.source})};
  }
  function importRows(rows, kind='cards') {
    const isMaster = kind==='master';
    if (!Array.isArray(rows) || !rows.length || rows.length>(isMaster?100000:5000)
        || (!isMaster && cards.length+rows.length>5000))
      throw Error('Bitte eine Liste mit 1 bis '+(isMaster?'100.000 Profilen':'5.000 Karten insgesamt')+' laden.');
    const cleanRows=rows.map((r,i)=>clean(r,i,isMaster));
    if (isMaster) {
      const byId = new Map(), byHandle = new Map();
      for (const r of cleanRows) {
        if (byId.has(r.sec_uid) && byId.get(r.sec_uid)!==r.handle ||
            byHandle.has(r.handle) && byHandle.get(r.handle)!==r.sec_uid)
          throw Error('Die Masterliste enthält widersprüchliche Zuordnungen. Bisheriger Stand bleibt erhalten.');
        byId.set(r.sec_uid,r.handle); byHandle.set(r.handle,r.sec_uid);
      }
      master={byId,byHandle};
    } else cards=cards.concat(cleanRows);
  }
  function summary() {
    const grouped = new Map(), idsByHandle = new Map();
    for (const [i,c] of cards.entries()) {
      const key=c.sec_uid||('unknown:'+i);
      if (!grouped.has(key)) grouped.set(key,{sec_uid:c.sec_uid, names:new Set(), sources:new Set(),count:0});
      const g=grouped.get(key);
      g.names.add(c.handle); g.sources.add(c.source); g.count++;
      if (c.sec_uid) {
        if (!idsByHandle.has(c.handle)) idsByHandle.set(c.handle,new Set());
        idsByHandle.get(c.handle).add(c.sec_uid);
      }
    }
    const items = Array.from(grouped.values(), g=>{
      const names=[...g.names], id=g.sec_uid;
      const conflict=names.some(n=>idsByHandle.get(n)?.size>1 ||
        (master?.byHandle.has(n) && master.byHandle.get(n)!==id));
      const official=master?.byId.get(id);
      const status=!id?'missing':conflict?'conflict':official?'match':
        names.length>1?'rename':!master?'unchecked':'new';
      return {market,sec_uid:id,handle:official||names[0],aliases:names.filter(n=>n!==(official||names[0])),
        sources:[...g.sources].sort(),count:g.count,status};
    });
    return {items,received:cards.length,duplicates:cards.length-items.length,master:master?.byId.size??null,
      matched:items.filter(i=>i.status==='match').length};
  }
  return {importRows,summary,add(text,source) {
    if (typeof text!=='string'||text.length>64000) throw Error('Eingabe zu lang.');
    importRows(text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(handle=>({handle,market,source})));
  }, clear(){cards=[];master=null},
  review(){return summary().items.filter(i=>i.status==='match').map(({market,sec_uid,handle,sources})=>
    ({market,sec_uid,handle,sources,action:'review_only'}))}};
}

function zoeInboxView(root, engine, market) {
  const sources={highlights:'ZOE★ Highlights',dardan:'Dardan'};
  const labels={match:'In Masterliste',missing:'ID fehlt',conflict:'ID-Konflikt',unchecked:'Ohne Abgleich',rename:'Name prüfen',new:'Nicht gelistet'};
  root.innerHTML=`
    <div class="ib-note"><b>${market} · Lokaler Abgleich</b> Nur für diese Sitzung. Kein Zugriff auf Chats und kein automatischer Kontakt.</div>
    <div class="ib-totals"></div>
    <div class="ib-import">
      <button type="button" class="ib-cards">Profilkarten laden</button>
      <button type="button" class="ib-master">Masterliste laden</button>
      <input hidden type="file" accept=".json,application/json" aria-label="Profilkarten JSON">
      <input hidden type="file" accept=".json,application/json" aria-label="Masterliste JSON">
    </div>
    <p class="ib-caption"></p>
    <details><summary>Profil-Link oder @Name einfügen</summary>
      <div class="ib-source"><button aria-pressed="true" data-source="highlights">ZOE★ Highlights</button><button aria-pressed="false" data-source="dardan">Dardan</button></div>
      <textarea maxlength="64000" rows="2" placeholder="Ein Profil pro Zeile" aria-label="Geteilte Profile"></textarea>
      <button type="button" class="ib-add">Zur Klärung aufnehmen</button>
    </details>
    <div role="status" class="ib-info"></div>
    <div class="ib-controls"><input type="search" aria-label="Inbox durchsuchen" placeholder="Profil suchen"><button type="button" class="ib-toggle" aria-pressed="false">Nur offen</button></div>
    <div class="ib-list"></div>
    <button class="ib-next">Weitere anzeigen</button>
    <div class="ib-actions"><button class="ib-download">Prüfliste speichern</button><button class="ib-clear">Leeren</button></div>
    <p class="ib-foot"></p>`;
  const el=s=>root.querySelector(s), info=el('.ib-info');
  let limit=30,openOnly=false,source='highlights',state;
  function paint() {
    const term=el('input[type=search]').value.toLowerCase().trim().replace(/^@/,'');
    const rows=state.items.filter(i=>(!openOnly||i.status!=='match')&&[i.handle,...i.aliases].some(n=>n.includes(term)));
    el('.ib-list').innerHTML=rows.slice(0,limit).map(i=>`
      <div class="ib-row">
        <div><b>@${esc(i.handle)}</b><small>${i.sources.map(s=>sources[s]).join(' · ')}${i.count>1?' · '+fmt(i.count)+' Karten':''}</small>
        ${i.aliases.length?'<small>Auch als @'+i.aliases.map(esc).join(', @')+'</small>':''}</div>
        <span class="${i.status==='match'?'ib-ok':''}">${labels[i.status]}</span>
      </div>`).join('') || '<p>'+(state.received?'Keine passenden Einträge.':'Lade Profilkarten als JSON oder füge einen Profil-Link ein.')+'</p>';
    el('.ib-next').hidden=rows.length<=limit;
  }
  function update(message=''){
    state=engine.summary();
    el('.ib-totals').innerHTML=[[state.received,'Karten'],[state.duplicates,'Doppelt'],[state.matched,'Zugeordnet'],[state.items.length-state.matched,'Offen']]
      .map(([n,label])=>'<div><strong>'+fmt(n)+'</strong>'+label+'</div>').join('');
    el('.ib-caption').textContent=state.master===null?'JSON · Noch keine Masterliste geladen':fmt(state.master)+' Einträge in der Masterliste · '+market;
    el('.ib-download').disabled=!state.matched;
    el('.ib-clear').disabled=!state.received&&state.master===null;
    el('.ib-foot').textContent='Export aller '+fmt(state.matched)+' per ID zugeordneten Profile als JSON. Einladbarkeit und LIVE-Status müssen separat geprüft werden.';
    info.textContent=message;
    limit=30;paint();
  }
  const inputs=root.querySelectorAll('input[type=file]');
  for(const [index,kind] of ['cards','master'].entries()){
    const b=el('.ib-'+kind), file=inputs[index];
    b.onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];file.value='';if(!f)return;
      if(f.size>20*1024*1024){info.textContent='Datei zu groß. Maximal 20 MB.';return}
      b.disabled=true;
      try{
        const data=JSON.parse(await f.text());
        if (!root.isConnected) return;
        engine.importRows(data,kind);
        update(kind==='cards'?'Karten eingelesen.':'Masterliste abgeglichen.');
      }catch(e){info.textContent=e instanceof SyntaxError?'Ungültige JSON-Datei.':e.message}
      finally{b.disabled=false}
    };
  }
  for(const choice of root.querySelectorAll('[data-source]')) choice.onclick=()=>{
    source=choice.dataset.source;
    for(const c of root.querySelectorAll('[data-source]'))c.setAttribute('aria-pressed',String(c===choice));
  };
  el('.ib-add').onclick=()=>{
    try{engine.add(el('textarea').value,source);el('textarea').value='';el('details').open=false;
      update('Ohne stabile ID bleibt das Profil offen.')}
    catch(e){info.textContent=e.message}
  };
  el('.ib-toggle').onclick=()=>{openOnly=!openOnly;el('.ib-toggle').setAttribute('aria-pressed',String(openOnly));limit=30;paint()};
  el('input[type=search]').oninput=()=>{limit=30;paint()};
  el('.ib-next').onclick=()=>{limit+=30;paint()};
  el('.ib-clear').onclick=()=>{
    if(!window.confirm('Lokale Karten und Masterliste für '+market+' aus dieser Sitzung entfernen?'))return;
    engine.clear();el('textarea').value='';el('input[type=search]').value='';update('Lokale Ansicht geleert.');
  };
  el('.ib-download').onclick=()=>{
    const records=engine.review();if(!records.length)return;
    const href=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=href;a.download='ZOE-Inbox-'+market+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(href),30000);
  };
  update();
}

// Uses the shell's esc(), fmt() and time() helpers. Dates are source timestamps.
function creatorDetailPanel(detail) {
  if (!detail) return '';
  const clock = new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  const instant = stamp => esc(clock.format(stamp));
  const flag = v => v == null ? '–' : v ? 'Ja' : 'Nein';
  const fact = (name, value) => '<div><dt>'+name+'</dt><dd>'+esc(value)+'</dd></div>';
  const o = detail.official;
  const official = o ? '<h3>Entwicklung · '+esc(o.month)+'</h3><small>Backstage · '+instant(o.at)+' Uhr</small>'+
    '<dl>'+fact('LIVE-Zeit',time(o.liveMinutes))+fact('Diamanten (Monat)',fmt(o.diamonds))+fact('Agenturanteil USD',o.revenueUsd==null?'–':Number(o.revenueUsd).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}))+fact('Gültige Tage',fmt(o.validDays))+
    fact('Liga',o.league || '–')+fact('Star Creator',flag(o.starCreator))+
    fact('LIVE Pro',flag(o.livePro))+fact('Graduierungen',fmt(o.graduations))+'</dl>'+(o.league==null&&o.starCreator==null&&o.livePro==null&&o.graduations==null?'<small>Liga, Star Creator, LIVE Pro und Graduierung fehlen noch (Teamliste mit stabiler ID offen).</small>':'') :
    '<small>Monatswerte und Status aus Backstage fehlen noch.</small>';
  const rows = detail.history.map(r => {
    const state = r.state==='ended'?'Ende gemeldet':r.state==='live'?'LIVE gemeldet':'Status unklar';
    return '<li><div><b>'+(r.start==null?'Start unbekannt':'Start '+instant(r.start))+'</b>'+
      (r.minutesAtObservation==null?'':'<span>'+time(r.minutesAtObservation)+' bis zur Meldung</span>')+'</div>'+
      '<small>'+esc(r.source)+' · '+state+' · '+instant(r.at)+'</small>'+
      (r.diamonds==null?'':'<small>'+fmt(r.diamonds)+' Diamanten'+(r.partial?' (Teilwert)':'')+' · '+instant(r.measured)+'</small>')+'</li>';
  });
  const tips = (!detail.connected?'Raumdaten nicht verbunden.':detail.ambiguous?'Widersprüchliche Einträge ausgeblendet.':rows.length?'':'Kein bestätigter Raum im geladenen Zeitraum.');
  return '<section class="creator-detail" aria-label="Creator-Entwicklung">'+official+
    '<h3>Raummeldungen · letzte 6 Stunden</h3><small>Berliner Zeit · Ausschnitt aus dem Feed</small>'+
    (tips?'<p>'+tips+'</p>':'')+(rows.length?'<ul>'+rows.slice(0,3).join('')+'</ul>':'')+
    (rows.length>3?'<details><summary>Weitere Meldungen ('+(rows.length-3)+')</summary><ul>'+rows.slice(3).join('')+'</ul></details>':'')+'</section>';
}

/* ZOE-UI 1.0 · lokale Patches (Aura, 19.12.2026), markiert mit "ZOE-Patch":
   P1 Zaehlwerte aus dem Adapter (counts.live/own/watch) nur noch ueber fmt() ins HTML.
   P2 opts.logo: Original-Agenturlogo (nur gleiche Herkunft, Pfad mit "/") statt Platzhalter-Schriftmarke.
   P3 response.notice: Hinweis zu Datenstand/Abdeckung/Entwurf, escaped, ueber dem Inhalt.
   P4 Fehlertexte aus dem Adapter (error.zoe) escaped anzeigen statt nur Standardtext.
   P5 Stiller Refresh erneuert auch Kopf, Zaehler und Datenstand (Suchfeld bleibt erhalten).
   P6 Hintergrund-Refresh auch bei offenem Dialog/fokussiertem Suchfeld; Stand aelter als
      api.staleAfterMs (sonst 3 min): "Stand veraltet · zuletzt hh:mm", LIVE als "unklar".
   ZOE 1.1 (Aura, 19.12.2026), markiert mit "ZOE-1.1":
   U1 Marke nur über logo(market)/bindBrand aus brand.js (Originalbilder DE/FR), goldener Stern im Namen.
   U2 Darstellung in der Kopfzeile, Modus vor dem ersten Zeichnen.
   U3 Heute: Tageszahlen links, Jetzt live rechts (Desktop); mobil eine Spalte.
   U4 Rot = "Für mich ausblenden" (nur persönlich), Status "taken" = von jemand anderem reserviert.
   U5 opts.links: Rückweg in den klassischen Admin und zu Scout (ersetzt die zweite Leiste).
   U6 opts.onMarket: Land wird gespeichert (Cookie über den Adapter), unabhängig vom Modus.
   S1 Supporter 1.4: Schaltflaeche neben der Suche oeffnet Filter + Markierungen (supporter.js),
      Filterwert support (all|gift|visit) geht an api.query, auch in Masterliste und Meine Creator.
   S2 Supporter 1.4: Profil zeigt den Supporter-Block (wer -> wem, Geschenk, Menge, Zeit, Wert, Quelle).
   S3 Supporter 1.4: Glocke zeigt supporterPanel (CODE_04) aus response.alerts, Demo unveraendert.
   MC1 Meine Creator 1.4: "Jetzt LIVE" unter Meine Creator als Tabelle (meine-creator.js) mit
       Listenzustand und "–" mit Grund; Backstage-Analyse fuer einen gewaehlten eigenen Raum.
   MC2 entfallen (ZOE 1.7): Backstage-Test nur noch ueber "Einbettung testen" im Profil (room-test). */
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=(k,s=19)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgIcons[k]||''}</svg>`;
const icon=(a,k,title,cls='',size=19)=>`<button data-a="${a}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${ic(k,size)}</button>`;
const btn=(a,html,cls='')=>`<button data-a="${a}" class="${cls}">${html}</button>`;
const tag=(name,n)=>`<span>${name}</span><b class="num">${fmt(n)}</b>`;
const time=n=>n==null?'–':n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"><path fill="#50D8FF" d="M1 9 6 3H18L23 9 12 22Z"/><path fill="#A4F5FF" d="M1 9H23L18 3H6Z"/><path fill="#459BF6" d="M1 9H7L12 22ZM23 9H17L12 22Z"/><path fill="#FBFFFF" d="M7 9 12 3 17 9Z"/></svg>';
const modes={live:'LIVE-Scouting',master:'Masterliste',mine:'Meine Auswahl',off:'Deaktiviert',hidden:'Für mich ausgeblendet'/* ZOE-1.1 U4 */,own:'Meine Creator',today:'Dashboard',push:'Push-Planung'};
function mount(el,api,opts={}){
 if(!api?.query||!api.decide)throw Error('ZOE adapter required');
 const root=el.shadowRoot||el.attachShadow({mode:'open'});
 root.innerHTML=`<style>${styles}</style><div class="shell"><aside></aside><div class="main"><header></header><div id="notice" role="note"></div><div id="stale" role="status"></div><section id="body"></section></div><nav></nav><dialog></dialog><div class="toast" role="status" hidden></div></div>`;
 const $=s=>root.querySelector(s), on=(x,v)=>x===v?'on':'';
 const shell=$('.shell'),dialog=$('dialog');
 if(api.demo&&opts.portraits)shell.style.setProperty('--sheet','url("'+new URL(opts.portraits,document.baseURI).href+'")');
 let removeTiles=()=>{},disposed=false;
 let view=Object.hasOwn(modes,opts.start)?opts.start:'live',market=opts.market==='FR'?'FR':'DE',order='diamonds',only=false,offset=0,search='',layout='grid',result,token=0,undo,notice,throttle,month=false,pending=false,slotMap={},cleanVideo,lastOk=0,stale=false,bgFailed=false,support='all';/* ZOE-Patch P6, S1 */
 if(!api.demo){
   try{const saved=window.sessionStorage.getItem('zoe:market');if(saved==='FR'||saved==='DE')market=saved}catch{}
 }
 /* ZOE-1.1 U1/U2: Land und Modus sofort setzen, noch bevor Inhalte gezeichnet werden */
 const brandCtl=bindBrand(shell,market);
 const inboxByMarket = new Map();
 /* ZOE-1.1 U5: nur Pfade der eigenen Herkunft */
 const links=Array.isArray(opts.links)?opts.links.filter(l=>l&&typeof l.href==='string'&&/^\/(?!\/)[A-Za-z0-9._\/?=&-]*$/.test(l.href)&&typeof l.label==='string').slice(0,4):[];
 const linkLine=l=>`<a class="line" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',21)}<div><strong>${esc(l.label)}</strong><small>${esc(l.sub||'')}</small></div>${ic('ChevronRight',18)}</a>`;
 const staleAfter=Number.isFinite(api.staleAfterMs)&&api.staleAfterMs>0?api.staleAfterMs:180000;
 const hhmm=t=>new Date(t).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
 const limit=24;
 const photo=p=>p.photo!=null&&api.demo?`<span class="portrait" style="--x:${p.photo%4*100/3}%;--y:${Math.floor(p.photo/4)*50}%"></span>`:p.avatar&&/^https:\/\//.test(p.avatar)?`<img class="portrait" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="portrait placeholder">${esc(p.handle.slice(0,2).toUpperCase())}</span>`;
 const avatar=p=>`<span class="avatar">${photo(p)}</span>`;
 const label=p=>p.status==='off'?'Deaktiviert':p.status==='mine'?'Mir zugeordnet':p.status==='taken'?'Reserviert':({own:'Agentur',bound:'Gebunden',free:'Frei',unknown:'Prüfung offen'})[p.eligible]||'Prüfung offen';
 const cls=p=>p.eligible==='free'&&p.status==='active'?'green':'';
 /* ZOE-1.1 U1 (ersetzt ZOE-Patch P2 und den generierten Stern): eine Markenstelle, nur Originalbild je Land */
 const brand=()=>agencyHome(market);
 let liveOnly=view==='own'&&!api.demo;
 const pushVisible=()=>api.demo||market==='DE';
 function ownStatus(){
   const count=result.counts.own;
   if(stale||count==null)return 'LIVE-Stand unklar';
   if(count===0)return 'Gerade niemand live';
   if(!search&&(view==='today'||liveOnly)&&count!==result.total)
     return fmt(result.total)+' von '+fmt(count)+' LIVE-Profilen verfügbar';
   return fmt(count)+' gerade live';
 }
 function toast(msg,allow=false){if(disposed)return;clearTimeout(notice);let t=$('.toast');t.hidden=false;t.innerHTML=esc(msg)+(allow?btn('undo','Rückgängig'):'');notice=setTimeout(()=>t.hidden=true,5200)}
 let cancelTake=null,invitation='all';
 function close(){cancelTake?.();if(dialog.open)dialog.close();cleanVideo?.();cleanVideo=null;dialog.innerHTML=''}
 function show(html,cl=''){
 close();dialog.className=cl;dialog.innerHTML=html;dialog.showModal();dialog.scrollTop=0;
 }
 const bar=t=>`<div class="modalbar"><h2>${t}</h2>${icon('close','X','Schließen','square')}</div>`;
 function header(){
 /* ZOE-1.5 M1: Kopf und Menü auch ohne Daten (vor dem ersten Abruf, bei Ausfall) */
 const c=result?.counts||{};
 const nav=(v,k,t,n)=>btn('go-'+v,ic(k,20)+t+(n?'<b class="num">'+fmt(n)+'</b>':''),'navitem '+on(view,v));
 /* ZOE-1.1 U1/U5: Seitenleiste mit Originalmarke, Rückwege statt zweiter Leiste */
 $('aside').innerHTML=brand()+`<div class="navset">${nav('today','LayoutDashboard','Dashboard')}${nav('own','UsersRound','Meine Creator')}${(pushVisible()?nav('push','CalendarClock','Push-Planung'):'')}</div><small>RECRUITING</small><div class="navset">${nav('live','Radar','LIVE-Scouting',c.live)}${nav('mine','Bookmark','Meine Auswahl',c.mine)}${nav('master','ListChecks','Masterliste')}${btn('inbox12',ic('Inbox',20)+'Inbox','navitem')}${nav('off','UserRoundMinus','Deaktiviert',c.off)}${nav('hidden','Eye','Ausgeblendet',c.hidden)}${btn('more',ic('Menu',20)+'Menü','navitem')}</div>${links.length?'<small>WEITERE</small><div class="navset">'+links.map(l=>`<a class="navitem" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',20)}${esc(l.label)}</a>`).join('')+'</div>':''}<div class="account"><b>N</b><div><strong>Nesip</strong><small>Administrator</small></div></div>`;
 /* ZOE-1.1: EINE kompakte Kopfzeile (Marke, Land, Glocke). Die Marke steht mobil hier, am Desktop in der Seitenleiste. */
 $('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}<div class="crumb">${['today','own','push'].includes(view)?'Agentur':'Recruiting'} ${ic('ChevronRight',15)} <strong>${modes[view]}</strong></div><div class="right">${api.demo?btn('help','Demo','demo'):''}${marketSwitch(market)/* ZOE-1.5: Flaggen statt DE/FR-Text */}${appearanceButton()}${icon('alerts','Bell','Supporter-Hinweise','bell '+(c.watch?'dot':''),21)}</div>`;
 brandCtl.update(market);
 const bell=$('header .bell');
 if(bell)bell.disabled=!result;
 $('nav').innerHTML=[['today','LayoutDashboard','Dashboard'],['live','Radar','Scouting'],['mine','Bookmark','Auswahl'],['master','ListChecks','Liste'],['more','Menu','Mehr']].map(([v,k,t])=>btn(v==='more'?'more':'go-'+v,ic(k,22)+t,on(view,v)||v==='more'&&['push','own','off','hidden'].includes(view)?'on':'')).join('');
 }
 function decisions(p,wide=false){
 if(p.own||!p.id)return '';
 const off=p.status==='off',mine=p.status==='mine',id=esc(p.id);
 /* ZOE-1.1 U4: persönlich ausgeblendet → nur persönlich wieder einblenden */
 if(mine&&!p.hidden)return '<div data-id="'+id+'">'+btn('active',ic('RotateCcw',16)+'Freigeben','restore')+'</div>';
 if(p.hidden)return btn('active',ic('RotateCcw',16)+'Wieder einblenden','restore');
 /* ZOE-1.1 U4 (Codex P1): globaler Ausschluss nur mit ausdrücklicher Bestätigung aufheben */
 if(off)return btn('confirm-active',ic('RotateCcw',16)+'Global aktivieren …','restore');
 /* ZOE-1.1 U4: von jemand anderem reserviert → keine Aktion, nur Hinweis */
 if(p.status==='taken')return '<div class="blocked">Reserviert</div>';
 /* ZOE-1.1 U4: Rot blendet nur für mich aus (keine globale Deaktivierung) */
 return `<div class="decisions ${wide?'wide':''}" data-id="${id}"><button data-a="off" class="no" aria-label="@${esc(p.handle)} für mich ausblenden" title="Für mich ausblenden">${ic('X',21)}<span>Ausblenden</span></button>${wide?'':icon('profile','Info','Profil von @'+p.handle,'info',19)}${mine||p.eligible==='free'?`<button data-a="${mine?'active':'mine'}" class="yes" title="${mine?'Freigeben':'Mir zuordnen'}" aria-label="@${esc(p.handle)} ${mine?'freigeben':'mir zuordnen'}">${ic(mine?'RotateCcw':'Check',21)}<span>${mine?'Zurück':'Zu mir'}</span></button>`:'<div class="blocked">Prüfung offen</div>'}</div>`;
 }
 const watch=p=>p.watch?`<span class="watch">${ic('Star',14)} ${esc(p.watch)}</span>`:'';
 function liveURL(p){
   if(api.demo||stale||bgFailed||(p.own?result.teamOK===false:result.feedOK===false||result.sourceOK===false))return '';
   /* ZOE 1.7 + 1.6 zusammengefuehrt (Agent 04): EIN Linkweg. Quelle = serverseitig gebauter
      p.liveUrl (tiktokLiveUrl), hier nur die Sperrregeln aus 1.7 und der Abgleich mit dem Handle. */
   return directLiveURL(p,market);
 }
 function testURL(p){return opts.roomTest===true?roomTestURL(p,liveURL(p)):''}
 function scoutUnavailable(){return stale||bgFailed||result?.feedOK===false||result?.sourceOK===false}
 function scoutStatus(){
   const a=result.scoutInfo,c=result.diagnose?.coverage;
   const percentage=(n,d)=>d>0&&n>=0&&n<=d?(100*n/d).toLocaleString('de-DE',{maximumFractionDigits:2})+' %':'–';
   const scope=a?'Raumstatus für '+percentage(a.checked,a.active)+' der aktiven Kandidaten. LIVE vor der Prüfung.':
     'Stichprobe · '+percentage(c?.seenToday,c?.masterTotal)+' seit Tagesbeginn, höchstens 6 Stunden.';
   const updated=c?.masterAt?' Masterliste vom '+new Date(c.masterAt).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'})+' Uhr.':'';
   const facts=a?[['Masterliste',c?.masterTotal],['Aktiv im Abgleich',a.active],['Mit Raumstatus',a.checked],['Unbekannt',a.unknown],['LIVE gesichtet',a.live]]:
    [['Masterliste',c?.masterTotal],['Gesichtet · bis 6 h',c?.seenToday],['Frisch geprüft',c?.checkedFresh]];
   return '<div class="scope">'+facts.map(([k,n])=>'<div><small>'+esc(k)+'</small><strong>'+fmt(n??null)+'</strong></div>').join('')+
    icon('retry','RefreshCw','Jetzt aktualisieren','square')+'</div><small class="scope-note">'+
    (scoutUnavailable()?'Quelle unklar. Die letzte Sichtung belegt keinen aktuellen Stream.':esc(scope))+esc(updated)+'</small>';
 }
 function inviteTag(p){
   if(p.own||p.eligible!=='free'||scoutUnavailable())return '';
   const premium=p.invitation==='premium', txt=premium?'Premium':p.invitation==='regular'?'Regulär':'Typ unbekannt';
   return '<span class="invite-tag'+(premium?' premium':'')+'">'+txt+'</span>';
 }
 function tile(p){
 return `<article data-id="${esc(p.id)}"><button class="cover" data-a="profile" aria-label="Details @${esc(p.handle)}">${photo(p)}<span class="preview"></span><div class="shade"></div>${api.demo||!p.avatar?'':'<span class="missing">Profilbild</span>'}<div class="badges"><span class="live">${stale?'unklar':'<i></i>LIVE'}</span><span class="viewer">${ic('Eye',15)}${fmt(p.eyes)}</span></div><div class="cardtext">${inviteTag(p)}${watch(p)}<strong>@${esc(p.handle)}</strong><div class="facts">${stone()}${fmt(p.diamonds)}<em></em>${ic('Clock3',15)}${time(p.minutes)}</div></div></button>${decisions(p)}${/* ZOE 1.6: neuer Tab, Scroll und Filter bleiben hier erhalten; Einbetten blockiert */liveURL(p)?`<a class="ttlink" href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer">LIVE auf TikTok öffnen · extern ${ic('ExternalLink',14)}</a>${view==='live'?btn('side-live','Im Nebenfenster','side-live'):''}`:''}</article>`;
 }
 function row(p,compact=false){
 return `<div class="row" data-id="${esc(p.id)}"><button class="person" data-a="profile">${avatar(p)}<div><strong>@${esc(p.handle)}</strong>${inviteTag(p)}<small class="${cls(p)}">${p.live?(stale?'LIVE unklar · ':'<i class="red"></i>LIVE · '):''}${label(p)}${p.live?' · '+time(p.minutes):''}</small></div></button>${p.live?`<span class="stat">${stone()}${fmt(p.diamonds)}</span>`:''}${!compact&&!p.own?decisions(p):icon('profile','ChevronRight','Profil')}</div>`
 }
 function head(extra=''){
 return `<div class="heading"><h1>${modes[view]}</h1>${extra}</div>`;
 }
 function tools(){
 const c=result.counts;
 return `<div class="tools"><label class="search">${ic('Search')}<input id="find" type="search" autocomplete="off" placeholder="Creator suchen" aria-label="Creator suchen" value="${esc(search)}"></label>${['live','master','own'].includes(view)?btn('watch',watchInner(),'filter '+(only||support!=='all'?'chosen':'')):''}<div class="grow"></div><label class="sort">${ic('ArrowDownWideNarrow',18)}<select aria-label="Sortieren">${Object.entries({diamonds:'Diamanten',eyes:'Zuschauer',minutes:'Dauer',name:'Name A–Z'}).map(([v,k])=>`<option value="${v}" ${order===v?'selected':''}>${k}</option>`).join('')}</select>${ic('ChevronDown',15)}</label>${['live','own'].includes(view)?'<div class="switch">'+icon('grid','LayoutGrid','Kacheln',on(layout,'grid'))+icon('list','List','Listenansicht',on(layout,'list'))+'</div>':''}</div>`;
 }
 const watchInner=()=>ic('Star',17)+'Supporter'+(result.counts.watch?'<b>'+fmt(result.counts.watch)+'</b>':'');
 /* ZOE-Patch P5: Kopfbereich getrennt von Suchfeld/Werkzeugen, damit der stille Refresh ihn erneuern kann */
 function page(){return `<div id="top">${top()}</div>`+tools()+`<div id="results"></div>`}
 function top(){
 const c=result.counts,live=view==='live',master=view==='master';
 let extras=live?((stale||scoutUnavailable()||c.live==null)?'<span class="pill">Stand unklar</span>':`<span class="pill"><i class="red"></i>${fmt(c.live)} frei</span>`)/* ZOE-Patch P1/P6 */:master&&api.demo?btn('reimport',ic('RefreshCw',15)+'Import testen','filter'):'';
 return head(extras)+`<div class="sub">${/* ZOE-1.1: c.master ist KEINE Masterlisten-Groesse, sondern Masterprofile, die im 6-h-Fenster in Raeumen gesichtet wurden ("52") */''}${live?'Geprüft und frei · '+market:master?'Master-Kandidaten im Datenstand (Räume der letzten 6 h und Entscheidungen) · '+fmt(c.master):view==='mine'?'Nur deine Reservierungen':view==='off'?'Globale Ausschlüsse (alter roter Knopf), bleiben bis zum bestätigten Aktivieren.':view==='hidden'?'Nur für dich ausgeblendet. Alle anderen sehen diese Profile weiter.':ownStatus()}${live||view==='own'?' · '+esc(result.summary.asOf):''}</div>`+
 (live&&!api.demo?scoutStatus()+'<div class="tabs invite-filter" role="group" aria-label="Einladungsart">'+
    [['all','Alle'],['regular','Regulär'],['premium','Premium']].map(([key,title])=>btn('type-'+key,title,on(invitation,key))).join('')+'</div>':'')+
 (view==='own'&&!api.demo?'<div class="tabs">'+btn('own-now','Jetzt LIVE',liveOnly?'on':'')+btn('own-all','Alle Creator',liveOnly?'':'on')+'</div>':'')+
 (master||view==='off'||view==='hidden'?`<div class="tabs">${btn('go-master',tag('Kandidaten',c.master),on(view,'master'))}${btn('go-hidden',tag('Ausgeblendet',c.hidden),on(view,'hidden'))}${btn('go-off',tag('Global aus',c.off),on(view,'off'))}</div>`:'');
 }
 function bindTiles(){
 if(!api.attachTile||!window.IntersectionObserver)return;
 const players=new Map(), visible=new Set();
 const update=()=>{
 for(const [target,stop] of players)if(!visible.has(target)||document.hidden){stop?.();players.delete(target)}
 if(document.hidden)return;
 for(const target of visible){
 if(players.size>=4)break;
 if(players.has(target))continue;
 const profile=result.items.find(p=>p.id===target.closest('[data-id]').dataset.id);
 if(profile)players.set(target,api.attachTile(target,profile));
 }
 };
 const observer=new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.isIntersecting&&entry.intersectionRatio>=0.35)visible.add(entry.target);else visible.delete(entry.target);
 update()
 },{threshold:[0,.35]});
 root.querySelectorAll('.preview').forEach(t=>observer.observe(t));
 document.addEventListener('visibilitychange',update);
 removeTiles=()=>{observer.disconnect();document.removeEventListener('visibilitychange',update);visible.clear();update();removeTiles=()=>{}};
 }
 function listing(){
 const {total,items}=result;
 if(view==='live'&&scoutUnavailable())return '<div class="empty"><strong>LIVE-Stand unklar</strong><p>Die Quelle fehlt oder ist veraltet. Es werden keine veralteten Profile angeboten.</p>'+btn('retry','Aktualisieren','primary')+'</div>';
 /* ZOE-Patch MC1: Meine Creator → Jetzt LIVE als Tabelle mit Listenzustand */
 if(view==='own'&&liveOnly&&!api.demo&&!search&&result.ownList)return ownTable(result);
 if(!total&&view==='live'&&invitation!=='all')return '<div class="empty"><strong>Keine passenden LIVEs</strong>'+btn('type-all','Alle Einladungsarten','primary')+'</div>';
 if(!total&&view==='own'&&!search)return '<div class="empty"><strong>'+ownStatus()+'</strong>'+btn(liveOnly?'own-all':'retry',liveOnly?'Alle Creator':'Aktualisieren','primary')+'</div>';
 if(!total)return `<div class="empty">${ic('Inbox',32)}<strong>${search||only||support!=='all'?'Keine Treffer':view==='off'?'Keine deaktivierten Profile':view==='hidden'?'Nichts für dich ausgeblendet':view==='mine'?'Deine Auswahl ist leer':view==='live'?'Gerade keine bestätigten Lives':'Keine Profile'}</strong>${/* ZOE 1.4: Grund vom Server (ABNAHME_SCOUT_0003), escaped */view==='live'&&!search&&!only&&support==='all'&&result.emptyText?'<p>'+esc(result.emptyText)+'</p>':''}${btn(search||only||support!=='all'?'clear':'go-'+(view==='live'?'master':'live'),search||only||support!=='all'?'Filter löschen':view==='live'?'Masterliste öffnen':'Zum Scouting','primary')}</div>`;
 let grid=layout==='grid'&&(view==='live'||view==='own');
 let data=view==='live'?items.filter(p=>p.live===true&&p.eligible==='free'&&!p.own&&!p.hidden&&p.status==='active'&&p.market===market):grid?items.filter(p=>p.live):items;

 if(view==='live'&&!data.length&&total<=limit)return '<p>Gerade keine bestätigten freien LIVEs.</p>';
 return `<div class="${grid?'grid':'rows'}">${data.map(p=>grid?tile(p):row(p)).join('')}</div>`+(grid&&view==='own'&&items.some(p=>!p.live)?`<h2>Weitere Creator</h2><div class="rows">${items.filter(p=>!p.live).map(p=>row(p)).join('')}</div>`:'')+(total>items.length?`<div class="pages">${offset?icon('prev','ChevronLeft','Zurück','square'):''}${fmt(offset+1)}–${fmt(offset+items.length)} von ${fmt(total)}${offset+limit<total?icon('next','ChevronRight','Weiter','square'):''}</div>`:'');
 }
 function profile(p){
 let stats=[['Diamanten',fmt(p.live?p.diamonds:null)],['Dauer',p.live?time(p.minutes):'–'],['Zuschauer',fmt(p.live?p.eyes:null)],['Aufrufe',fmt(p.live?p.views:null)],['Likes',fmt(p.live?p.likes:null)],['Liga',esc(p.league||'–')]];
 show(`<div data-id="${esc(p.id)}">${bar('Creator-Profil')}<div class="bigperson">${avatar(p)}<div><h2>@${esc(p.handle)}</h2><small>${p.market==='FR'?'Frankreich':'Deutschland'} · ${label(p)} ${p.live?'· LIVE':''}</small></div></div>
 ${p.live?`<div id="preview"></div>${api.demo?'<small>Beispielprofil · simulierte LIVE-Daten</small>':(liveURL(p)?`<a href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok), kein Video im Portal">LIVE auf TikTok öffnen · extern ${ic('ExternalLink',16)}</a>`:'<small>Kein gültiger TikTok-Link (Handle ungeprüft oder Stand unklar).</small>')+(testURL(p)?btn('room-test','Einbettung testen','restore'):'')}`:''}
 ${!p.own&&p.eligible==='free'&&!scoutUnavailable()?'<div class="invite-info"><span>Einladungsart</span>'+inviteTag(p)+'</div><small>'+(p.eligibilityAt?'Einladbarkeit geprüft um '+esc(new Date(p.eligibilityAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin'}))+' Uhr. ':'')+'„Zu mir“ löst eine Abschlussprüfung aus.</small>':''}
 <div class="stats">${stats.map(([txt,val])=>`<div><small>${txt}</small><strong>${val}</strong></div>`).join('')}</div>
 ${p.watch?`<div class="highlight">${ic('Star')}<div><strong>${esc(p.watch)}</strong><small>${p.gift?esc(p.gift.name)+' · '+fmt(p.gift.amount)+' '+esc(p.gift.unit):'Markierter Supporter · Geschenk unbestätigt'}</small></div></div>`:''}
 ${api.demo?'':supportBlock(p,result?.supportState)}
 ${/* ZOE 1.5 (03/09): Profilindex eigener Creator aus creator-detail.js, sonst bisherige Historie */p.sightings?'<h3>Weitere Räume · letzte 6 Stunden</h3>'+(p.sightings.length?p.sightings.map(h=>'<div class="history"><span>'+esc(new Date(h.at).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}))+'</span><b>'+stone()+fmt(h.diamonds)+'</b></div>').join(''):'<small>Keine weitere Sichtung im Datenstand.</small>'):p.detail?creatorDetailPanel(p.detail):`<h3>Letzte Lives</h3><small>${fmt(p.sessions)} Streams an ${fmt(p.days)} Tagen · letzte 30 Tage</small>
 ${(p.history||[]).map(h=>`<div class="history"><span>${esc(h.date)}</span><span>${time(h.minutes)}</span><b>${stone()}${fmt(h.diamonds)}</b></div>`).join('')}`}
 ${!p.own?`<div class="foot">${decisions(p,true)}${/* ZOE 1.4: globales Deaktivieren nur in der Masterliste, eigene Admin-Aktion mit Begründung */view==='master'&&api.global&&p.status==='active'&&!p.hidden?btn('confirm-off',ic('X',16)+'Global deaktivieren …','restore'):''}<small>${p.status==='off'?'Globaler Ausschluss. Nur manuelles Aktivieren hebt ihn auf.':p.status==='taken'?'Von jemand anderem reserviert.':'„Ausblenden“ gilt nur für dich. Alle anderen sehen das Profil weiter. „Zu mir“ reserviert es für dich allein.'}</small></div>`:''}</div>`);
 if(p.live&&api.attachPreview)cleanVideo=api.attachPreview($('#preview'),p);
 }
 const line=(a,k,title,sub)=>btn(a,`${ic(k,21)}<div><strong>${title}</strong><small>${sub}</small></div>${ic('ChevronRight',18)}`,'line');
 /* ZOE-1.4 D1: Dashboard aus summary.board (lib/zoe-ui/dashboard.ts). Jede Zahl mit Art (Ist/Prognose/Vergleich),
    Zustand (gerundet, bestätigte 0, "–" mit Grund), Quelle und Messzeit. Ohne board alte Ansicht (Fallback). */
 const KIND={ist:'Ist',schaetzung:'Schätzung',prognose:'Prognose',bezug:'Vergleich'};
 const berlin=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+' Uhr':'unbekannt'};
 function mval(m){
 if(!m||m.state==='missing'||m.value==null)return '–';
 const v=Number(m.value);
 if(m.unit==='diamonds'&&m.state==='rounded'&&m.raw)return esc(m.raw);
 const sign=m.key==='hour'&&v>0?'+':'';
 const pre=m.state==='rounded'?'≈ ':'';
 if(m.unit==='usd')return pre+v.toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' $';
 if(m.unit==='percent')return pre+v.toLocaleString('de-DE',{maximumFractionDigits:2})+' %';
 return pre+sign+v.toLocaleString('de-DE');
 }
 const mtag=m=>`<em class="kind k-${esc(m.kind)}">${KIND[m.kind]||''}</em>`+(m.state==='rounded'?'<em class="kind k-round">gerundet</em>':m.state==='zero'?'<em class="kind k-zero">bestätigt 0</em>':'');
 /* Codex R2 P3: "Jetzt LIVE" bleibt ein Knopf zu "Meine Creator" */
 const mtile=m=>{if(!m)return '';const inner=`<small>${esc(m.label)}</small><strong>${mval(m)}</strong><span class="tags">${mtag(m)}</span><small class="why">${esc(m.note||m.period)}</small>`,cl=`tile${m.state==='missing'?' miss':''}`,t=esc(m.source+' · '+m.period);
 return m.key==='liveNow'?`<button type="button" data-a="go-own" class="${cl} open-team" title="${t}">${inner}</button>`:`<div class="${cl}" title="${t}">${inner}</div>`};
 const pick=(list,k)=>(list||[]).find(m=>m.key===k);
 /* ZOE-1.4 D3 (Codex P2): fehlender Bonuswert zeigt "–" mit Grund, bestätigte 0 bleibt 0 */
 const pcell=m=>mval(m)+(m&&(m.state==='missing'||m.value==null)?`<small class="why">${esc(m?.note||'fehlt')}</small>`:'');
 function srcLine(sec,what){
 if(!sec)return '';
 const at=sec.measuredAt?berlin(sec.measuredAt):'Messzeit unbekannt';
 return `<div class="srcline${sec.stale||!sec.valid?' old':''}">${esc(what)} · Stand ${esc(at)}${sec.stale?' · <b>veraltet, letzter verlässlicher Stand</b>':''}${sec.valid?'':' · '+esc(sec.reason||'')}</div>`;
 }
 /* ZOE-1.6.3 H1: Aura-Historie. Nur Belegtes: Vergleich gleicher Wochentage bis zur gleichen Uhrzeit,
    Korridor, stärkste Stunde. Zu wenig Historie wird genannt, keine Chancen in Prozent. Mobil aufklappbar. */
 function histBlock(h){
 if(!h)return '';
 const c=h.compare,hr=h.hour,n=v=>v==null?'–':Number(v).toLocaleString('de-DE');
 const head=c.ok?`${esc(c.weekday)} bis ${esc(c.untilLocal)} · ${c.pct==null?'–':(c.pct>0?'+':'')+c.pct.toLocaleString('de-DE')+' %'} zum Schnitt`:esc(c.reason||'Kein Vergleich');
 const rows=c.ok?`<div class="pots" role="table" aria-label="Vergleich gleicher Wochentage"><div class="pothead" role="row"><span role="columnheader">Tag</span><span role="columnheader">Stand</span><span role="columnheader">Uhrzeit</span></div>${c.samples.map(x=>`<div role="row"><span role="cell">${esc(x.day)}</span><span role="cell">${c.approx?'≈ ':''}${n(x.value)}</span><span role="cell" class="prog">${esc(x.at)}</span></div>`).join('')}<div role="row" class="potsum"><span role="cell">Korridor</span><span role="cell">${n(c.min)} – ${n(c.max)}</span><span role="cell" class="prog">Ø ${n(c.avg)}</span></div></div>`:'';
 const best=hr.ok?`Stärkste Stunde heute: ${esc(hr.from)}–${esc(hr.at)} · ${hr.approx?'≈ ':''}+${n(hr.gain)} Diamanten`:'Stärkste Stunde heute: '+esc(hr.reason||'–');
 return `<details class="hist"><summary><span>Vergleich und Verlauf <em class="kind k-bezug">Vergleich</em></span><small>${head}</small></summary>
 ${rows}<small class="why">${best}</small>
 <small class="why">Tagesgrenze laut Backstage ${c.dayStart?esc(berlin(c.dayStart)):'–'} · Messzeit ${c.measuredAt?esc(berlin(c.measuredAt)):'–'} · ${c.samples.length} frühere ${esc(c.weekday)}e mit Stand bis zur gleichen Uhrzeit${c.approx?' · Werte laut Karte gerundet':''}. Eigene Auswertung der gespeicherten Stände, keine Prognose.</small></details>`
 }
 function stageBlock(st){
 if(!st)return '';
 const n=v=>v==null?'–':Number(v).toLocaleString('de-DE');
 if(!st.ok)return `<div class="srcline">Nächste Anreizstufe: – · ${esc(st.reason||'')}</div>`;
 return `<div class="section"><h2>Inkrementeller Anreiz</h2></div><div class="tiles">
 <div class="tile"><small>Erreicht</small><strong>${st.reached?esc(st.reached.label):'–'}</strong><span class="tags"><em class="kind k-bezug">Eigene Berechnung</em></span><small class="why">${st.reached?'ab '+st.reached.rate+' % des Bezugswerts':'unter 70 % des Bezugswerts'}</small></div>
 <div class="tile"><small>Bis nächste Stufe</small><strong>${st.next?n(st.next.gap):'–'}</strong><span class="tags"><em class="kind k-bezug">Eigene Berechnung</em></span><small class="why">${st.next?esc(st.next.label)+' bei '+st.next.rate+' % = '+n(st.next.threshold)+' Diamanten':'höchste Stufe erreicht'}</small></div>
 </div><small class="why">Bezugswert ${esc(st.month)}: ${n(st.reference)} Diamanten. ${esc(st.source)}. Keine Backstage-Prognose.</small>`
 }
 function dayBoard(b){
 const d=b.day,M=d.metrics,dia=pick(M,'diamonds'),hr=pick(M,'hour');
 return `<div class="hero"><span>${stone()} Diamanten heute <em class="kind k-ist">Ist</em>${dia&&dia.state==='rounded'?'<em class="kind k-round">gerundet</em>':''}</span><strong>${mval(dia)}</strong><span>Letzte Stunde · ${mval(hr)}${hr&&hr.note?' · '+esc(hr.note):''}</span></div>
 ${srcLine(d,'Backstage Tageskarte '+b.market)}
 <div class="tiles">${['diamondsYesterday','active','activeYesterday','newCreators','goLive','validGoLive','validActive','liveNow','total'].map(k=>mtile(pick(M,k))).join('')}</div>
 ${histBlock(result.summary.history)}`
 }
 function monthBoard(b){
 const m=b.month,M=m.metrics,cur=pick(M,'monthDiamonds'),vs=pick(M,'monthVsPrev');
 if(!m.valid)return `<div class="hero"><span>${stone()} Diamanten im Monat</span><strong>–</strong><span>${esc(m.reason||'Monatsquelle fehlt')}</span></div>`;
 const pots=['stufen','aktivitaet','inkrementell','regional'];
 const B=m.bonus,F=m.forecast,ist=pick(B,'bonusIst'),pro=pick(F,'bonusPrognose');
 return `<div class="hero"><span>${stone()} Diamanten ${esc(m.monthLabel||'im Monat')} <em class="kind k-ist">Ist</em></span><strong>${mval(cur)}</strong><span>Stand zum Vormonat · ${mval(vs)}${vs&&vs.note?' · '+esc(vs.note):''}</span></div>
 ${srcLine(m,'Backstage Monatsabruf '+b.market)}
 <div class="tiles">${['monthPrev','monthActive','monthRate'].map(k=>mtile(pick(M,k))).concat(mtile(pick(F,'diamondsPrognose'))).join('')}</div>
 <div class="section"><h2>Bonusarten</h2></div>
 <div class="pots" role="table" aria-label="Bonusarten Ist und Prognose"><div class="pothead" role="row"><span role="columnheader">Anreiz</span><span role="columnheader">Ist</span><span role="columnheader">Prognose</span></div>
 ${pots.map(k=>{const a=pick(B,'pot_'+k),f=pick(F,'fpot_'+k);return `<div role="row"><span role="cell">${esc(a?.label||k)}</span><span role="cell">${pcell(a)}</span><span role="cell" class="prog">${pcell(f)}</span></div>`}).join('')}
 <div role="row" class="potsum"><span role="cell">Bonus gesamt</span><span role="cell">${pcell(ist)}</span><span role="cell" class="prog">${pcell(pro)}</span></div></div>
 <small class="why">Ist und Prognose kommen beide aus Backstage. Die Prognose ist die Hochrechnung von Backstage bis Monatsende, kein erreichter Wert. Vormonat = gleicher Zeitraum im Vormonat.</small>
 ${stageBlock(result.summary.history?.stage)}`
 }
 /* ZOE-1.4 D2: unvollständige oder unklare LIVE-Liste ehrlich anzeigen */
 function liveHint(b){const l=b&&pick(b.day.metrics,'liveNow');return l&&l.note&&/geladen|unklar|nicht lesbar/.test(l.note)?`<div class="srcline old">${esc(l.note)}</div>`:''}
 function today(){
 const s=result.summary,b=s.board;
 const left=b?(month?monthBoard(b):dayBoard(b)):`<div class="hero"><span>${stone()} Diamanten ${month?'im Monat':'heute'}</span><strong>${fmt(month?s.month:s.today)}</strong><span>${month?'Bonus bisher · '+(s.bonus==null?'–':fmt(s.bonus)+' $'):'Letzte Stunde · '+(s.growth==null?'–':'+'+fmt(s.growth))}</span></div>
 <div class="kpis"><div><small>${month?'Prognose':'Gestern'}</small><strong>${month?(s.forecast==null?'–':fmt(s.forecast)+' $'):fmt(s.yesterday)}</strong></div><div><small>Aktiv</small><strong>${fmt(s.active)}</strong></div><div><small>Gültig live</small><strong>${s.rate==null?'–':fmt(s.rate)+' %'}</strong></div><div><small>Jetzt live</small><strong>${fmt(stale?null:result.counts.own)}</strong></div></div>`;
 return head('<div class="switch">'+btn('day','Tag',month?'':'on')+btn('month','Monat',month?'on':'')+'</div>')+`<div class="sub">${market} · ${esc(s.asOf)}</div>
 <div class="day">
 <div class="daycol">${left}
 <div class="section"><h2>Heute im Fokus</h2></div><div class="rows">${(pushVisible()?line('go-push','CalendarClock','Push-Zeiten anfragen','Mittwoch bis Sonntag'):'')}${line('go-live','Radar','Scouting öffnen',(scoutUnavailable()||result.counts.live==null)?'Stand unklar':fmt(result.counts.live)+' freie LIVE-Profile')}${line('showwatch','Gift','Markierte Supporter',fmt(result.counts.watch)+' Hinweise im Scouting')}${line('go-mine','Bookmark','Meine Auswahl',fmt(result.counts.mine)+' zugeordnet')}</div>
 </div>
 <div class="daycol"><div class="section"><h2><button type="button" data-a="go-own">Jetzt LIVE</button></h2>${btn('go-own','Alle ansehen','link')}</div>${liveHint(b)}<div class="rows">${result.items.slice(0,6).map(p=>row(p,true)).join('')||'<p>'+ownStatus()+'</p>'}</div></div>
 </div>`
 }/* ZOE-1.1 U3 + ZOE-1.4 D1: Tageszahlen + Fokus links, Jetzt live rechts; "Stand fehlt" ≠ "Niemand live" */
 function push(){
 if(!api.readSlots||!api.saveSlots)return head()+'<p>Die Push-Planung ist noch nicht angebunden.</p>';
 return head()+`<div class="sub">Mittwoch bis Sonntag · lokale Zeit · Entwurf</div><div class="rows">${line('request','MessageSquareText','Zeiten anfragen','Erinnerung für Samstag kopieren')}${line('plan','CalendarClock','Plan für Yang','Aus eingetragenen Zeiten erstellen')}</div><h2>Rückmeldungen</h2><div class="rows">${result.items.map(p=>`<div data-id="${esc(p.id)}">${line('edit','Clock3','@'+esc(p.handle),esc(slotMap[p.id]?.join(' · ')||'Zeiten eintragen'))}</div>`).join('')}</div>`
 }
 const weekdays=['Mi','Do','Fr','Sa','So'];
 function edit(p){
 show(bar('@'+esc(p.handle))+'<p>Pro Tag eine Startzeit für die kommende Push-Woche.</p><form data-id="'+esc(p.id)+'">'+weekdays.map(d=>`<label class="slot">${d}<input aria-label="${d}" type="time" value="${esc(slotMap[p.id]?.find(s=>s.startsWith(d))?.slice(3)||'')}"></label>`).join('')+'<button class="primary" type="submit">Entwurf speichern</button></form>');
 }
 function textSheet(title,str){show(bar(title)+'<textarea readonly>'+esc(str)+'</textarea>'+btn('copy',ic('Copy',17)+'Text kopieren','primary'))}
 async function refresh(quiet=false){
 if(disposed)return;
 const now=++token;
 try{
 // Der Server filtert die eigene LIVE-Liste vor der Seiteneinteilung.
 const source=view==='own'&&liveOnly?'today':view;
 const res=await api.query({view:source,market,search,order,only,support,invitation,offset,limit});
 if(token!==now)return;
 if(res.total<=offset&&offset){offset=Math.floor(Math.max(0,res.total-1)/limit)*limit;return refresh()}
 if(view==='push'&&api.readSlots){
 const slots=await Promise.all(res.items.map(async p=>[p.id,await api.readSlots(p.id)]));
 if(token!==now)return;slotMap=Object.fromEntries(slots)
 }
 const dialogId=dialog.open&&dialog.querySelector('[data-id]')?.dataset.id;
 const prior=dialogId&&result?.items.find(i=>i.id===dialogId);
 result=res;
 lastOk=Date.now();stale=false;bgFailed=false;/* Codex P2 (Abgleich 1.7): vor dem Profil-Neuaufbau */
 if(prior){
   const next=res.items.find(i=>i.id===dialogId);
   if(!next||['session','scoutSession','live','version','eligible','status','hidden','market','handle','own','backstageRoomId'].some(k=>next[k]!==prior[k])){
     close();toast('LIVE oder Verfügbarkeit geändert. Bitte Profil neu öffnen.')
   }else if(dialog.className==='room-test-dialog'){
     if(!testURL(next))close();
   }else if(dialog.querySelector('.bigperson')&&!api.demo){
     const y=dialog.scrollTop;profile(next);dialog.scrollTop=y
   }
 }
 paint(quiet);
 }catch(e){if(token!==now)return;
 /* ZOE-Patch P6: misslungener Hintergrund-Refresh laesst den letzten Stand stehen und meldet es */
 if(quiet&&result){if(dialog.className==='room-test-dialog')close();bgFailed=true;
   /* Codex P2 (Abgleich 1.7): offenes Profil ohne veralteten LIVE-Link neu zeichnen */
   const oid=dialog.open&&dialog.querySelector('.bigperson')&&!api.demo&&dialog.querySelector('[data-id]')?.dataset.id;
   const op=oid&&result.items.find(i=>i.id===oid);if(op){const y=dialog.scrollTop;profile(op);dialog.scrollTop=y}
   checkStale(true);return}
 resetView();$('#body').innerHTML='<p>'+(typeof e?.zoe==='string'?esc(e.zoe):'Daten konnten nicht geladen werden.')+'</p>'+btn('retry','Erneut versuchen','primary')}/* ZOE-Patch P4 */
 }
 function paint(quiet){
 if(disposed||!result)return;
 removeTiles();header();
  const message=typeof result.notice==='string'?esc(result.notice):'';
  /* B3: lange Diagnose bleibt einklappbar, jetzt innerhalb von "Datenquelle und Abdeckung" */
  const more=typeof result.noticeMore==='string'&&result.noticeMore?`<details class="more-notice"><summary>Diagnose anzeigen</summary>${esc(result.noticeMore)}</details>`:'';
  const expanded=$('#notice').querySelector?.('details')?.open;/* auch ohne vollstaendiges DOM (Tests, alte Browser) */
  $('#notice').innerHTML=message&&['live','master','mine','off','hidden'].includes(view)?
   '<details'+(expanded?' open':'')+'><summary>Datenquelle und Abdeckung · '+market+'</summary>'+message+more+'</details>':message+more;
 /* ZOE-Patch P6: Alter des Stands sichtbar */
 $('#stale').innerHTML=stale||bgFailed?esc((stale?'Stand veraltet · zuletzt ':'Aktualisierung fehlgeschlagen · Stand ')+hhmm(lastOk)+(stale?' · LIVE-Angaben unklar':'')):'';
 shell.classList.toggle('stale',stale);
 const body=$('#body');
 if(view==='today')body.innerHTML=today();
 else if(view==='push')body.innerHTML=push();
 else{
 /* ZOE-Patch P5: still = Kopf, Supporter-Zaehler und Liste neu, Suchfeld unangetastet */
 if(!quiet||!$('#results')||!$('#top'))body.innerHTML=page();
 else{$('#top').innerHTML=top();const w=$('[data-a="watch"]');if(w)w.innerHTML=watchInner()}
 $('#results').innerHTML=listing();bindTiles()}
 }
 /* ZOE-Patch P6: Alter des letzten erfolgreichen Abrufs regelmaessig pruefen */
 function checkStale(force=false){
 if(disposed||!result)return;
 const s=Date.now()-lastOk>staleAfter;
 if(s!==stale||force){stale=s;if(s&&dialog.open&&dialog.querySelector('[data-id]'))close();paint(true)}
 }
 const staleTimer=setInterval(()=>checkStale(),15000);
 function resetView(){
 removeTiles();close();result=null;undo=undefined;clearTimeout(notice);$('.toast').hidden=true;
 stale=false;bgFailed=false;$('#notice').innerHTML='';$('#stale').innerHTML='';shell.classList.remove('stale');
 $('#body').innerHTML='<p role="status">Daten werden geladen …</p>';header()
 }
 function go(v,watch=false){
 if(v==='push'&&!api.demo){
   if(market!=='DE')return toast('Push-Zeiten sind nur für Deutschland verfügbar.');
   return window.location.assign('/portal/admin/planung');
 }
 if(v==='own'&&view!=='own')liveOnly=!api.demo;
 clearTimeout(throttle);view=v;offset=0;invitation='all';only=false;support='all';search='';month=false;order='diamonds';resetView();if(watch){if(api.demo)only=true;else support='gift'}window.scrollTo(0,0);return refresh()}
 // Only a typed pre-commit verification response permits another attempt.
 // Never retry a network failure or a write with unknown outcome.
 async function commitChoice(p,state,confirm){
   const request={id:p.id,state,version:p.version,...(confirm?{confirm}:{}),...(state==='mine'&&p.scoutSession?{scoutSession:p.scoutSession}:{})};
   const country=market;let ticket;
   for(let i=0;;i++){
     try{return await api.decide(request,ticket)}
     catch(e){
       if(!e?.retryCheck||!request.scoutSession||i>=8||disposed||document.hidden||country!==market||scoutUnavailable())throw e;
       ticket=e.ticket??ticket;if(!ticket)throw e;
       show(bar('Verfügbarkeit prüfen')+'<p role="status">@'+esc(p.handle)+' wird nach Bestätigung automatisch für dich reserviert.</p>'+btn('abort-take','Abbrechen','restore'),'take-wait');
       const proceed=await new Promise(resolve=>{
         const timer=setTimeout(()=>{cancelTake=null;resolve(true)},3000);
         cancelTake=()=>{clearTimeout(timer);cancelTake=null;resolve(false)}
       });
       if(!proceed||!dialog.open||disposed||document.hidden||country!==market||scoutUnavailable())throw {zoe:'Prüfung abgebrochen. Keine Reservierung.'};
       dialog.innerHTML='<p role="status">Antwort wird geprüft …</p>';
     }
   }
 }
 async function decide(p,state,reverse=false,confirm){
 if(pending||!p)return;
 if(stale||bgFailed||(state==='mine'&&scoutUnavailable()))return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 pending=true;
 try{
 /* ZOE 1.4: confirm nur aus dem Dialog "Ja, global aktivieren" (Server verlangt ihn) */
 const rc=await commitChoice(p,state,confirm);
 undo={id:p.id,version:rc.revision,previous:rc.previous};
 /* ZOE-1.1 U4: globales Aktivieren ohne Rückgängig-Knopf (Rückgängig wäre sonst nur persönliches Ausblenden) */
 const global=state==='active'&&p.status==='off'&&!p.hidden;
 close();await refresh();toast(reverse?'Änderung rückgängig gemacht':global?'Global wieder aktiv':({off:'Für dich ausgeblendet',mine:'Dir zugeordnet',active:p.hidden?'Wieder eingeblendet':'Wieder aktiv'})[state],!reverse&&!global&&rc.previous!=='mine');
 }catch(e){close();await refresh();toast(typeof e?.zoe==='string'?e.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}/* ZOE-Patch P4 (toast escaped selbst) */
 finally{pending=false}
 }
 function click(e){
 const b=e.target.closest('[data-a]');if(!b)return;
 if(pending){if(cancelTake&&['close','abort-take'].includes(b.dataset.a))close();return}
 const a=b.dataset.a,id=b.closest('[data-id]')?.dataset.id,p=result?.items.find(i=>i.id===id);
 if(a==='side-live'&&p&&view==='live'){
   const url=liveURL(p);if(url)window.open(url,'_blank','popup,noopener,noreferrer,width=450,height=810');
   return;
 }
 if(a.startsWith('go-'))return go(a.slice(3));
 if(a==='market-DE'||a==='market-FR'){
   market=a.slice(-2);
   if(!api.demo){try{window.sessionStorage.setItem('zoe:market',market)}catch{}}
   try{opts.onMarket?.(market)}catch{};
   return go(view)
 }/* ZOE-1.1 U6 + 1.3: veraltete Anfragen verwirft token in refresh() */
 if(a==='profile'&&p&&stale)return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 if(a==='room-test'&&p&&testURL(p)){
   return show(bar('LIVE-Ansicht')+roomTestMarkup(p,testURL(p),liveURL(p)),'room-test-dialog');
 }
 if(a==='profile'&&p)return profile(p);
 /* ZOE-1.1 U4 (Codex P1): eigene Bestätigung für das globale Aktivieren */
 if(a==='confirm-active'&&p)return show(bar('Global aktivieren')+`<div data-id="${esc(p.id)}"><p>@${esc(p.handle)} ist global ausgeschlossen. Aktivieren hebt den Ausschluss für alle Nutzer auf.</p>${btn('global-active',ic('RotateCcw',16)+'Ja, global aktivieren','primary')}</div>`);
 if(a==='global-active'&&p)return decide(p,'active',false,'GLOBAL:reactivate:'+p.id);
 /* ZOE 1.4: globales Deaktivieren mit Bestätigungsdialog und Pflicht-Begründung (3–200 Zeichen) */
 if(a==='confirm-off'&&p&&api.global)return show(bar('Global deaktivieren')+`<form data-id="${esc(p.id)}" data-global="deactivate"><p>@${esc(p.handle)} wird für alle Nutzer ausgeschlossen. Nur „Global aktivieren …“ hebt das wieder auf. Persönliche Auswahl und Ausblendungen bleiben unberührt.</p><label>Begründung<textarea name="reason" minlength="3" maxlength="200" required placeholder="z. B. bereits bei anderer Agentur"></textarea></label><button class="primary" type="submit">Ja, global deaktivieren</button></form>`);
 if(['off','mine','active'].includes(a))return decide(p,a);
 if(a==='undo'&&undo)return decide(undo,undo.previous,true);
 if(a==='close')return close();
 if((a==='grid'||a==='list')&&result){layout=a;removeTiles();$('#results').innerHTML=listing();bindTiles();return}
 if(a==='own-now'||a==='own-all'){liveOnly=a==='own-now';offset=0}
 if(a==='watch'){if(api.demo){only=!only;offset=0}else return show(bar('Supporter · Markierungen und Filter')+supportSheet(result,only?'gift':support))}
 if(a.startsWith('sup-')){support=a.slice(4);only=false;offset=0;close()}
 if((a==='day'||a==='month')&&result){month=a==='month';$('#body').innerHTML=today();return}
 if(['type-all','type-regular','type-premium'].includes(a)&&view==='live'){
   invitation=a.slice(5);offset=0;return refresh()
 }
 if(a==='clear')return go(view);
 if(a==='prev'||a==='next'){offset+=a==='next'?limit:-limit;window.scrollTo(0,0)}
 if(a==='help')return show(bar('Design-Test')+`<p>Alle Profile, Bilder und LIVE-Werte sind Beispiele. Entscheidungen bleiben in diesem Browser.</p><p>Rot deaktiviert, Grün ordnet dir ein Profil zu. Prüfe den Ausschluss unter Masterliste mit „Import testen“.</p><p>50.000 simulierte Profile einschließlich der eigenen Creator, auf DE und FR verteilt. Kein Versand und keine Verbindung zu TikTok.</p>`);
 if(a==='inbox12'){
   if(!inboxByMarket.has(market))inboxByMarket.set(market,zoeInboxEngine(market));
   show(bar('Inbox')+'<div class="ib"></div>','ib-dialog');
   zoeInboxView(dialog.querySelector('.ib'),inboxByMarket.get(market),market);
   return;
 }
 if(a==='menu'||a==='more'){
 /* ZOE-1.1 U2/U5: Navigation und Rückwege */
 show(bar('Menü')+line('go-today','LayoutDashboard','Dashboard','')+line('go-live','Radar','LIVE-Scouting','')+line('go-mine','Bookmark','Meine Auswahl','')+line('go-master','ListChecks','Masterliste','')+line('inbox12','Inbox','Inbox','Geteilte Profile')+line('go-own','UsersRound','Meine Creator','Lives und Profile')+(pushVisible()?line('go-push','CalendarClock','Push-Planung','Deutschland · Mittwoch bis Sonntag'):'')+line('go-hidden','Eye','Für mich ausgeblendet',fmt(result?.counts?.hidden)+' Profile')+line('go-off','UserRoundMinus','Deaktiviert','Globale Ausschlüsse')+links.map(linkLine).join('')+(api.demo?line('help','Info','Design-Test','Beispieldaten'):''));
 return}
 if(a==='alerts'&&!result)return;
 if(a==='alerts')return show(bar('Supporter-Hinweise')+(api.demo?'<p>'+fmt(result.counts.watch)+' freie LIVE-Profile mit markierten Supportern in '+market+'.</p>'+btn('showwatch','Treffer ansehen','primary'):supporterPanel(result.alerts,market,stale)));/* ZOE-Patch S3 */
 if(a==='showwatch')return go('live',true);
 if(a==='reimport'&&api.demo){api.importAgain().then(async r=>{await refresh();toast(fmt(r.total)+' Testprofile · '+fmt(r.off)+' deaktiviert')});return}
 if(a==='edit'&&p)return edit(p);
 if(a==='request')return textSheet('Erinnerung',market==='DE'?'Bitte schick mir bis Sonntagabend deine gewünschten Push-Zeiten für Mittwoch bis Sonntag mit Tag und Uhrzeit. Vielen Dank!':'Envoie-moi tes créneaux de promotion du mercredi au dimanche avant dimanche soir, avec le jour et l’heure. Merci !');
 if(a==='plan'){
 const rows=weekdays.flatMap(day=>result.items.flatMap(p=>(slotMap[p.id]||[]).filter(s=>s.startsWith(day)).map(s=>s+' · @'+p.handle)).sort());
 return rows.length?textSheet('Plan für Yang','Hi Yang, hier sind die gewünschten Push-Zeiten für '+market+' für die kommende Woche.\n\n'+rows.join('\n')):toast('Bitte zuerst Zeiten eintragen.')
 }
 if(a==='copy'){const box=$('textarea');box.select();navigator.clipboard?.writeText(box.value).then(()=>b.textContent='Kopiert').catch(()=>b.textContent='Bitte Auswahl kopieren');return}
 refresh()
 }
 const bindings=new AbortController();
 if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelTake?.()},{signal:bindings.signal});
 const listen=(name,fn)=>root.addEventListener(name,fn,{signal:bindings.signal});
 listen('click',click);
 listen('input',e=>{if(e.target.id==='find'){search=e.target.value;offset=0;clearTimeout(throttle);throttle=setTimeout(()=>refresh(true),160)}});
 listen('change',e=>{if(e.target.tagName==='SELECT'){order=e.target.value;offset=0;refresh()}});
 listen('submit',async e=>{e.preventDefault();
 /* ZOE 1.4: globales Deaktivieren (eigene Admin-Aktion), Fehlertext vom Server anzeigen */
 if(e.target.dataset.global==='deactivate'){if(pending)return;const id=e.target.dataset.id,p=result?.items.find(i=>i.id===id),reason=(e.target.querySelector('textarea')?.value||'').trim();if(!p||reason.length<3||reason.length>200){toast('Bitte eine Begründung mit 3 bis 200 Zeichen eingeben.');return}pending=true;try{await api.global({id:p.id,action:'deactivate',version:p.version,confirm:'GLOBAL:deactivate:'+p.id,reason});close();await refresh();toast('Global deaktiviert',false)}catch(err){close();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Nicht geändert. Bitte Status prüfen.')}finally{pending=false}return}
 const inputs=[...e.target.querySelectorAll('input')];try{await api.saveSlots(e.target.dataset.id,inputs.flatMap((f,i)=>f.value?[weekdays[i]+' '+f.value]:[]));close();await refresh();toast('Zeiten gespeichert')}catch{close();toast('Nicht gespeichert')}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()});
 const reload=()=>{if(!pending)refresh(true)};/* ZOE-Patch P6: auch bei offenem Dialog/Suchfeld; Dialog bleibt offen */
 window.addEventListener('storage',reload);
 const unsubscribe=api.subscribe?.(reload);
 /* ZOE-1.5 M1: Menü und Kopf sofort, Daten folgen */
 header();$('#body').innerHTML='<p class="loading" role="status">Daten werden geladen …</p>';
 refresh();
 return {refresh:reload,destroy(){inboxByMarket.clear();disposed=true;bindings.abort();removeTiles();++token;close();clearTimeout(notice);clearTimeout(throttle);clearInterval(staleTimer);unsubscribe?.();window.removeEventListener('storage',reload);brandCtl.dispose();root.innerHTML='';}};
}
window.ZoeUI={mount};

/* Supporter 1.4 · Anzeige (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js
   in dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn).
   Regeln (lib/supporter/events.ts):
   - Geschenk nur angezeigt, wenn es dem Host mit stabiler ID zugeordnet ist.
   - Gast ohne ID / unbekannter Empfaenger: nur als Zahl "nicht zugeordnet".
   - Anwesenheit getrennt vom Geschenk, Agentur nie aus Geschenken abgeleitet.
   - Wert nur als Katalogwert gekennzeichnet, sonst "kein belastbares Feld".
   - Supporter nur als Markierung (Label/Hash), nie mit Klarnamen. */
const supWhen=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' Uhr':'–'};
const supInactive='<small class="supnote">Erfassung nicht aktiv: Die Raumverbindung läuft gerade nicht. Neue Geschenke werden nicht erfasst, das ist keine bestätigte Null.</small>';
const supKnown=k=>k==='team'?'eigener Creator':k==='master'?'Masterliste':'unbekannter Host · nur Hinweis, nicht im Bestand';
const supFilters={all:'Alle Profile',gift:'Mit Geschenk eines markierten Supporters',visit:'Mit Anwesenheit eines markierten Supporters'};

// Supporter-Block im Creator-Profil
function supportBlock(p,sourceState){
 const s=p.supporter;
 const head='<h3>Supporter</h3>'+(sourceState==='inactive'?supInactive:'');
 if(sourceState==='missing'||s?.state==='missing')return head+'<div class="support"><small>Daten fehlen · Ereignisquelle nicht lesbar. Das heißt nicht, dass niemand geschenkt hat.</small></div>';
 if(!s)return head+'<div class="support"><small>Keine markierten Ereignisse im aktuellen Datenfenster. Erfasst werden nur verbundene Räume.</small></div>';
 const gifts=(s.gifts||[]).map(g=>`<div class="supline" data-event="${esc(g.eventId)}"><strong>${esc(g.supporter)} → ${esc(g.recipient)}</strong><small>${esc(g.gift??'Geschenk (Name fehlt)')} · ${fmt(g.count)}× · ${supWhen(g.at)}${g.room?' · Raum '+esc(g.room):''}</small><small>Wert: ${g.value==null?'kein belastbares Feld':fmt(g.value)+' '+esc(g.unit)} · Quelle: ${esc(g.source)}</small></div>`).join('');
 const more=s.giftTotal>(s.gifts||[]).length?`<small>+${fmt(s.giftTotal-s.gifts.length)} ältere Geschenke</small>`:'';
 const u=s.unassigned||{},open=(u.guest||0)+(u.unknown||0)+(u.hostWithoutId||0);
 const unassigned=open?`<small class="supnote">${fmt(open)} Geschenk${open===1?'':'e'} markierter Supporter im Raum nicht zugeordnet (${fmt(u.guest||0)} an Gäste ohne ID, ${fmt(u.unknown||0)} Empfänger unbekannt, ${fmt(u.hostWithoutId||0)} Raum ohne stabile ID). Nicht @${esc(p.handle)} zugerechnet.</small>`:'';
 const visits=s.visitTotal?`<h4>Anwesenheit (kein Geschenk)</h4>${(s.visits||[]).map(v=>`<div class="supline"><strong>${esc(v.supporter)}</strong><small>im Raum seit ${supWhen(v.at)}</small></div>`).join('')}${s.visitTotal>(s.visits||[]).length?`<small>+${fmt(s.visitTotal-s.visits.length)} weitere</small>`:''}`:'';
 return head+`<div class="support">${gifts?`<h4>Geschenke an diesen Creator · ${fmt(s.supporters)} Supporter</h4>${gifts}${more}`:'<small>Kein zugeordnetes Geschenk eines markierten Supporters.</small>'}${unassigned}${visits}<h4>Agentur</h4><small>Bekannte Agentur: Daten fehlen. Wird nie aus Geschenken abgeleitet.</small><small class="supnote">Ausgewertet ${supWhen(s.checkedAt)}</small></div>`;
}

// Dialog hinter der Schaltflaeche neben der Suche: Filter + Markierungen
function supportSheet(res,current){
 const marks=res.markings||[];
 const opts=Object.entries(supFilters).map(([k,t])=>`<button data-a="sup-${k}" class="supopt ${current===k?'on':''}" aria-pressed="${current===k}">${esc(t)}</button>`).join('');
 const list=res.supportState==='missing'?'<p>Daten fehlen · Ereignisquelle nicht lesbar.</p>':marks.length?marks.map(m=>`<div class="supline"><strong>${esc(m.supporter)}</strong><small>Geschenke an ${fmt(m.creatorsWithGift)} Creator · ${fmt(m.gifts)} Ereignisse · ${fmt(m.visits)}× anwesend${m.lastAt?' · zuletzt '+supWhen(m.lastAt):''}</small>${(m.recipients||[]).length?`<details class="suprec"><summary>Empfänger (${fmt(m.recipients.length)})</summary>${m.recipients.map(r=>`<small>${esc(r.handle)} · ${fmt(r.gifts)}× · ${supWhen(r.lastAt)} · ${esc(supKnown(r.known))}</small>`).join('')}</details>`:''}</div>`).join(''):'<p>Keine markierten Ereignisse im Datenfenster. Watchlist leer oder keine Raumverbindung.</p>';
 return `<h3>Filter</h3><div class="supopts">${opts}</div><h3>Markierte Supporter</h3>${res.supportState==='inactive'?supInactive:''}<small>Nur verbundene Räume, keine Vollständigkeit für fremde Räume. Gäste ohne ID werden nie dem Host zugerechnet.</small><div class="support">${list}</div>`;
}

// ── Glocke "Supporter-Hinweise" aus CODE_04 (Codex 1.4, 20.12.2026), unverändert übernommen ──
// esc, fmt und btn aus ui.js. Kein Netzwerkzugriff beim Öffnen.
function supporterPanel(alerts, market, stale) {
  if (stale) return '<p>Stand veraltet. Die Hinweise erscheinen wieder, sobald aktuelle Daten vorliegen.</p>';
  if (!Array.isArray(alerts)) return '<p>Supporter-Hinweise sind deaktiviert oder die Verbindung fehlt.</p>';
  if (!alerts.length) return '<p>Aktuell keine bestätigten Geschenke an geprüfte, freie LIVE-Profile in '+esc(market)+'.</p>';
  const when = new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  const creators = new Set(alerts.map(a=>a.creatorId)).size;
  const rows = alerts.map(a=>{
    const recipient = esc('@'+a.handle);
    const path = /^([a-z0-9_][a-z0-9._]{0,22}[a-z0-9_])$/i.test(a.handle)
      ? '<a href="https://www.tiktok.com/@'+encodeURIComponent(a.handle)+'/live" target="_blank" rel="noopener noreferrer">'+recipient+'</a>' : recipient;
    return '<div class="history"><div style="overflow-wrap:anywhere"><strong>'+esc(a.supporter)+'</strong>'+path+
      '<small>'+fmt(a.count)+' × '+esc(a.giftName||'Geschenk')+'</small></div><time>'+esc(when.format(a.at))+'</time></div>';
  }).join('');
  return '<p>'+fmt(creators)+(creators===1?' freies LIVE-Profil':' freie LIVE-Profile')+' · '+esc(market)+' · Berliner Zeit</p>'+
    btn('showwatch','Treffer ansehen','primary')+'<p>Bestätigte Geschenke an die Hosts</p>'+rows;
}

/* Meine Creator 1.4 (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js in
   dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn, time, stone, avatar).
   - Alle laufenden eigenen LIVEs je Markt, Reihenfolge vom Server (Diamanten je LIVE absteigend).
   - Fehlender Wert = "–" mit Grund (p.notes), nie eine stille 0.
   - Listenzustand sichtbar: unvollstaendig deutlich, 0 nur bei bestaetigt leerer Liste.
   - Backstage-LIVE-Analyse: ueber das Profil ("Einbettung testen", ZOE 1.7, nur Vorschau). */

// Kopfzeile ueber der Liste: Zustand der eigenen LIVE-Liste
function ownBanner(list){
 if(!list)return '';
 const cls={complete:'ok',incomplete:'warn',empty:'ok',unclear:'warn'}[list.state]||'warn';
 const head={complete:'Vollständig',incomplete:'Unvollständig',empty:'Niemand LIVE',unclear:'Stand unklar'}[list.state]||'Stand unklar';
 const count=list.total==null?fmt(list.shown)+' geladen, Gesamtzahl unbekannt':fmt(list.shown)+' von '+fmt(list.total);
 return `<div class="ownlist ${cls}" role="status"><strong>${esc(head)} · ${count}</strong><small>${esc(list.note)}</small></div>`;
}

// Ein Wert mit Grund, wenn er fehlt oder eingeschraenkt ist
function ownCell(label,value,note){
 return `<div class="owncell"><small>${esc(label)}</small><strong>${value}</strong>${note?`<span class="ownnote">${esc(note)}</span>`:''}</div>`;
}

function ownRow(p){
 const n=p.notes||{};
 return `<div class="ownrow" data-id="${esc(p.id)}"><button class="person" data-a="profile"><span class="avatar"><span class="portrait placeholder">${esc(String(p.handle).slice(0,2).toUpperCase())}</span></span><div><strong>@${esc(p.handle)}</strong><small>${p.live?'<i class="red"></i>LIVE':p.live===null?'LIVE unklar':'nicht LIVE'}</small></div></button>
 <div class="owncells">${ownCell('Diamanten',stone()+fmt(p.diamonds),n.diamonds)}${ownCell('Dauer',time(p.minutes),n.minutes)}${ownCell('Zuschauer',fmt(p.eyes),n.eyes)}${ownCell('Aufrufe',fmt(p.views),n.views)}</div>
 ${p.backstageRoomId?'':'<small class="ownnote">Raum-ID fehlt, keine Backstage-Analyse</small>'}</div>`;
}

function ownTable(res){
 const live=res.items.filter(p=>p.live!==false);
 return ownBanner(res.ownList)+(live.length?`<div class="ownrows">${live.map(ownRow).join('')}</div>`:'');
}

})();
