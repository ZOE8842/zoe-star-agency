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
 if(!/^[a-zA-Z0-9._]{2,24}$/.test(name)||name.endsWith('.'))return '';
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
 return '<div class="room-test" data-id="'+esc(p.id)+'"><p>Backstage · @'+esc(p.handle)+'</p>'+
   '<p class="room-help">Kein Bild? Öffne das LIVE direkt auf TikTok.</p>'+liveLink(external,p.handle)+
   '<iframe title="Backstage LIVE" src="'+esc(url)+'" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin" allowfullscreen></iframe>'+
   btn('profile','Zurück zum Profil','restore')+'</div>';
}
const styles=":host{display:block;color:#171824;font:16px/1.4 DM,system-ui,sans-serif;--accent:#6045d9;--lav:#f0edff;--dim:#676b7c;--bd:#e4e6ed;--bg:#f7f8fb;--side:222px;--pad:clamp(24px,3vw,58px)}\n*{box-sizing:border-box} .shell{background:var(--bg);min-height:100dvh}button,input,textarea,select{font:inherit;color:inherit}button,select{cursor:pointer} button,a,.filter,.search,.sort,.right,.market,.switch,.tools,.heading,.crumb,.facts,.viewer,.badges,.watch,.live,.row,.person,.stat,.pages,.modalbar,.history,.history b,.section,.line,.account,.bigperson,.highlight,.tabs,.slot,.hero span,header,nav{display:flex;align-items:center;gap:8px}button{justify-content:center;border:none;background:none;padding:0;transition:background .15s,transform .15s;color:inherit}button:active{transform:scale(.97)}button:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #8681ff;outline-offset:-3px}svg{flex:none}small,.sub{font-size:14px;color:var(--dim)}small,strong{display:block}h1,h2,h3,p{margin:0}h1{font-size:clamp(28px,2.4vw,36px);line-height:1.16;letter-spacing:-.05em}h2{font-size:21px;letter-spacing:-.04em;margin:24px 0 12px}h3{margin:26px 0 4px}p{margin:16px 0;line-height:1.65}aside{width:var(--side);position:fixed;inset:0 auto 0 0;background:white;display:flex;flex-direction:column;border-right:1px solid var(--bd);padding:30px 16px 18px;overflow:auto}aside>small{font-size:12px;letter-spacing:.11em;font-weight:700;margin:34px 14px 14px;color:#8b8e9b}.brand{margin:0 12px 37px;display:inline-flex;flex-direction:column;align-items:start;gap:4px}.brand strong{font-size:34px;line-height:.95;letter-spacing:-.08em;color:#151523}.brand svg{margin-left:3px;vertical-align:top}.brand small{font-size:10px;font-weight:bold;letter-spacing:.18em;color:#545665}.navset{display:grid;gap:5px}.navitem{font-size:15px;letter-spacing:-.02em;color:#555969;height:46px;justify-content:start;padding:0 13px;border-radius:11px;gap:11px}.navitem.on,nav .on{background:var(--lav);color:var(--accent);font-weight:bold}.num{font-size:13px;border-radius:7px;background:#edf0f6;padding:2px 6px;margin-left:auto}.on .num{background:#e2dbff}.account{border-top:1px solid var(--bd);margin-top:auto;padding:21px 10px 0;gap:11px}.account b{border-radius:50%;background:#272437;color:#fff;display:grid;place-items:center;width:39px;height:39px}.account small{font-size:13px}\n.main{margin-left:var(--side)}header{height:74px;padding:0 var(--pad);background:white;justify-content:space-between;border-bottom:1px solid var(--bd)}.crumb{color:var(--dim);font-size:14px}.crumb strong{color:#2c2d3b}header .brand,nav{display:none}.right{gap:18px}.market,.switch{padding:4px;border-radius:12px;background:#f0f1f5;gap:2px}.market button,.switch button{padding:0 12px;border-radius:9px;height:33px;font-size:14px;font-weight:bold;color:#666c7a}.switch button{padding:0 10px}.market .on,.switch .on{background:white;color:#1c1c2a;box-shadow:0 1px 5px #1c234019}.flag{width:18px;height:13px;border-radius:3px;box-shadow:inset 0 0 0 1px #0001}.DE{background:linear-gradient(#181818 33%,#df2831 33% 66%,#ffcc39 66%)}.FR{background:linear-gradient(90deg,#1d43a1 33%,white 33% 66%,#ed384b 66%)}.demo{color:#6b6d7f;font-size:13px;border-bottom:1px dotted}.bell{position:relative;width:38px;height:38px;border-radius:10px}.dot:after{content:'';position:absolute;top:6px;right:7px;width:7px;height:7px;border-radius:50%;background:#fc3d64;border:1.5px solid white}\n#body{padding:30px var(--pad) 50px;max-width:1710px;margin:auto}.heading{gap:14px;justify-content:space-between}.sub{margin-top:7px}.pill{margin-right:auto;display:inline-flex;align-items:center;gap:6px;background:#ffe8ef;color:#d92150;font-weight:bold;font-size:14px;border-radius:20px;padding:5px 11px}.red,.live i{display:inline-block;width:7px;height:7px;background:#f5335b;border-radius:50%;vertical-align:middle}.tools{margin:24px 0 19px;gap:12px}.grow{flex:1}.filter,.search,.sort,.square{background:white;border:1px solid #dfe1ea;border-radius:11px;height:43px;padding:0 14px;font-size:14px;box-shadow:0 1px 2px #11223a04}.search{color:#868b9b;width:min(28%,300px);gap:10px}.search input{padding:0;color:#242837;width:100%;border:0;outline:0;min-width:0;background:transparent}.search:focus-within{border-color:var(--accent)}.filter svg{color:#a67614}.filter b{font-size:12px;padding:1px 6px;border-radius:6px;background:#fff2cb;color:#886415}.filter.chosen{background:#fff5d8;border-color:#dda943}.sort{position:relative;padding:0}.sort svg{position:absolute;pointer-events:none;left:12px}.sort svg:last-child{left:auto;right:11px}.sort select{appearance:none;padding:0 32px 0 37px;border:none;background:none;height:100%;border-radius:10px}.switch .on{color:var(--accent)}.tools .switch{background:#e9eaf1}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}.grid article,.rows,.kpis,.empty{background:white;border-radius:18px;box-shadow:0 3px 9px #20243b06,0 1px 3px #20243b06;border:1px solid #e6e7ed;overflow:hidden}.grid article{align-self:start;transition:box-shadow .2s}\n.cover{width:100%;position:relative;display:block;aspect-ratio: .9;overflow:hidden;background:#272338;text-align:left;color:white}.portrait,.shade{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}.portrait{background-image:var(--sheet);background-size:400% 300%;background-position:var(--x) var(--y);transform:scale(1.02);transition:transform .35s}.cover .portrait{height:120%;top:-5%}.placeholder{background:linear-gradient(155deg,#9598bb,#443f60);display:grid;place-items:center;font-size:1.15em;color:white}.shade{background:linear-gradient(#05071b3d,transparent 30%,transparent 42%,#05061744 60%,#050514e6 100%)}.badges,.cardtext{position:absolute;left:14px;right:14px}.badges{top:14px;justify-content:space-between}.viewer,.live,.watch{height:25px;border-radius:7px;padding:0 8px;gap:5px;font-size:13px;font-weight:bold;line-height:1}.viewer{background:#07081885;backdrop-filter:blur(10px)}.live{background:#fa3057;font-size:12px;letter-spacing:.035em}.live i{background:white;width:6px;height:6px}.cardtext{bottom:15px}.cardtext strong{font-size:clamp(19px,1.42vw,25px);letter-spacing:-.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 5px #16192733}.facts{font-size:14px;margin-top:5px;gap:5px}.facts em{width:1px;height:12px;background:#ffffff63;margin:0 5px}.watch{width:fit-content;background:#ffedbb;color:#563908;font-size:12px;height:23px;margin-bottom:5px;max-width:100%;overflow:hidden}.watch svg{fill:#df9e16;stroke:#9b6804}.decisions{display:grid;grid-template-columns:1fr 36px 1fr;gap:6px;align-items:center;padding:10px}.decisions button,.restore{border-radius:10px;font-size:14px;font-weight:bold;min-height:40px;gap:5px}.no{background:#fff0f2;color:#d02a47}.yes{background:#e4f8ef;color:#05734f}.info{color:#72778a}.blocked{font-size:12px;text-align:center;color:#6b6d7f}.wide{grid-template-columns:1fr 1fr;padding:0}.wide button{min-height:46px}.restore{padding:0 10px;color:var(--accent);background:var(--lav)}\n.rows{padding:0 17px}.row,.history,.slot{min-height:74px;justify-content:space-between}.rows>:not(:last-child),.history,.slot,.line:not(:last-child){border-bottom:1px solid #ebeef3}.person,.line{text-align:left;justify-content:start;flex:1;min-width:0;gap:13px}.person>div{min-width:0}.person strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.person small,.line small{margin-top:3px}.person small{font-size:13px}.green{color:#067952}.avatar{position:relative;overflow:hidden;flex:none;width:44px;height:44px;border-radius:50%;background:#ebe9ff}.avatar .portrait{height:133%;top:-10%}.stat{gap:5px;font-size:14px;font-weight:bold;margin-left:auto}.row>.decisions{width:246px}.row>button:last-child{min-width:42px;min-height:42px}.empty{display:grid;justify-items:center;gap:18px;padding:50px 12px}.primary{padding:12px 19px;background:var(--accent);color:white;border-radius:12px;font-weight:bold}.pages,.tabs{justify-content:center;gap:15px;margin-top:20px}.tabs{justify-content:start;gap:22px;border-bottom:1px solid var(--bd)}.tabs button{padding:10px 0;color:var(--dim);border-bottom:2px solid transparent;font-size:14px}.tabs .on{color:var(--accent);border-color:currentColor}.square{padding:0;width:42px}\ndialog{position:fixed;inset:0 0 0 auto;margin:0;padding:24px;width:min(100%,440px);height:100dvh;max-height:100dvh;max-width:100%;border:0;background:white;color:inherit;overscroll-behavior:contain;box-shadow:-10px 0 44px #14172e17}dialog::backdrop{background:#15152873;backdrop-filter:blur(3px)}.modalbar,.section{justify-content:space-between}.modalbar h2,.section h2,.bigperson h2{margin:0}.bigperson{margin:20px 0 15px;gap:14px;overflow-wrap:anywhere}.bigperson .avatar{width:68px;height:68px}.stats,.kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px 4px;padding:18px;background:var(--bg);border-radius:15px;margin:18px 0}.stats strong,.kpis strong{font-size:19px;margin-top:4px;letter-spacing:-.035em}.stats small{font-size:13px}.highlight{padding:14px;gap:12px;background:#fff6dd;color:#7e560d;border-radius:14px}.history{font-size:14px;min-height:46px}.foot{position:sticky;bottom:-24px;background:white;padding:16px 0 calc(16px + env(safe-area-inset-bottom))}.foot small{margin-top:10px;font-size:13px}.foot button.restore{width:100%}.line{width:100%;padding:18px 0}.line>svg:last-child{margin-left:auto;color:var(--dim)}.line>svg:first-child,a,.link{color:var(--accent)}.slot input,textarea{border-radius:10px;border:1px solid var(--bd);padding:10px;background:var(--bg)}textarea{width:100%;height:220px;margin:16px 0}.slot{min-height:60px}form .primary{margin-top:20px;width:100%}.toast{position:fixed;bottom:30px;left:50%;transform:translateX(-50%);background:#201f2d;color:white;padding:14px 18px;border-radius:13px;font-size:14px;width:max-content;max-width:95%;box-shadow:0 6px 25px #20243b30;z-index:5}.toast button{color:#dbd1ff;font-weight:bold;display:inline-flex;margin-left:12px}.today,.columns{display:grid;grid-template-columns:1.12fr 1fr;gap:18px}.today{margin-top:24px}.hero{background:radial-gradient(ellipse at 99% 10%,#8768f9,transparent 65%),linear-gradient(135deg,#242039,#492da0);color:white;border-radius:18px;padding:25px;display:flex;flex-direction:column;justify-content:space-between;gap:12px}.hero strong{font-size:40px;letter-spacing:-.055em}.hero span:last-child{font-size:14px;color:#e5ddff}.kpis{background:white;margin:0;grid-template-columns:1fr 1fr;padding:22px}.kpis strong{font-size:23px}.section{margin:28px 0 14px}.link{font-weight:bold;font-size:14px}.columns>div{min-width:0}\n@media(hover:hover){.navitem:not(.on):hover,.line:hover,.info:hover,.bell:hover,.square:hover{background:#f5f5fa}.no:hover{background:#ffdae2}.yes:hover{background:#b4f4d7}.cover:hover .portrait{transform:scale(1.055)}article:hover{box-shadow:0 8px 22px #20243b14}}\n@media(min-width:1650px){.grid{grid-template-columns:repeat(5,minmax(0,1fr))}}\n@media(max-width:1260px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}:host{--side:206px;--pad:24px}.navitem{padding:0 8px}.columns{grid-template-columns:1fr 1fr}.row{gap:5px}.columns .row>button:last-child{min-width:20px}}\n@media(max-width:995px){aside,.crumb{display:none}.main{margin:0}header .brand{display:flex;margin:0;gap:2px}.brand strong{font-size:26px}.brand svg{width:16px;height:16px}.brand small{font-size:8px}header{height:65px}nav{display:flex;justify-content:space-evenly;position:fixed;bottom:0;left:0;right:0;background:white;z-index:4;border-top:1px solid var(--bd);padding:5px 0 calc(5px + env(safe-area-inset-bottom));gap:0}nav button{flex-direction:column;gap:4px;min-width:19%;height:55px;font-size:12px;color:#616677}nav .on{background:white}.toast{bottom:calc(78px + env(safe-area-inset-bottom))}#body{padding-bottom:calc(95px + env(safe-area-inset-bottom))}.decisions:not(.wide) span{display:none}}\n@media(max-width:740px){:host{--pad:16px}#body{padding-top:21px}.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}.tools{gap:8px;flex-wrap:wrap;margin:17px 0 14px}.grow{display:none}.filter,.search,.sort{height:41px}.search{flex:1;min-width:120px;padding:0 10px;gap:6px}.search input{font-size:16px}.search input::placeholder{font-size:14px}.sort select{padding:0;width:40px;opacity:0}.sort svg{left:10px}.sort svg:last-child{display:none}.tools .switch{display:none}.filter{padding:0 11px;font-size:13px;gap:5px}.sub{font-size:13px}.cardtext,.badges{left:10px;right:10px}.badges{top:10px}.cardtext{bottom:10px}.viewer,.live{font-size:12px;height:22px;padding:0 6px;gap:4px}.facts{font-size:13px;gap:4px;margin-top:3px}.facts em{margin:0 2px}.cardtext strong{font-size:17px}.watch{font-size:12px;margin-bottom:4px;height:21px;padding:0 6px}.cover{aspect-ratio:.77}.cover .portrait{height:101%;top:0}.decisions:not(.wide){padding:6px;gap:3px;grid-template-columns:1fr 35px 1fr}.decisions:not(.wide) button{min-height:41px}.grid article{border-radius:15px}.right{gap:12px}.market button{padding:0 9px}.heading{gap:10px}.pill{padding:4px 9px;font-size:13px}.columns{display:flex;flex-direction:column-reverse;gap:0}.today{grid-template-columns:1fr;gap:10px;margin-top:16px}.kpis{grid-template-columns:repeat(4,1fr);padding:14px 9px;gap:4px;text-align:center}.kpis small{font-size:12px}.kpis strong{font-size:16px}.hero{padding:17px;gap:5px}.hero strong{font-size:34px}.section{margin:18px 0 10px}.line{padding:13px 0}.rows{padding:0 10px}.row{gap:4px;min-height:66px}.row>.decisions:not(.wide){width:126px;padding:0;gap:3px}.row>.decisions .info{display:none}.row>.decisions:not(.wide){grid-template-columns:1fr 1fr;width:90px}.row:has(.decisions) .stat,.row:has(.restore) .stat{display:none}.row>.restore{font-size:13px;padding:0 6px}.person{gap:8px}.person strong{font-size:14px}.person small{font-size:12px}.avatar{width:36px;height:36px}.row>button:last-child{min-width:22px}.heading .filter{padding:0 8px}.row .blocked{font-size:10px}.heading h1{font-size:26px}.tabs{gap:15px}.tabs button{gap:5px}dialog{padding:19px}.foot{bottom:-19px}}\n@media(max-width:390px){:host{--pad:11px}.right{gap:7px}.grid{gap:9px}.facts{font-size:12px}.cardtext strong{font-size:16px}.heading h1{font-size:24px}.heading .filter svg,.filter b,.market .flag{display:none}.market button{padding:0 10px}.search{min-width:90px}.search input::placeholder{font-size:13px}.cardtext,.badges{left:7px;right:7px}.cover{aspect-ratio:.74}.decisions:not(.wide){padding:4px}.facts svg{width:14px}.row:has(.decisions) .avatar{display:none}.stats{padding:10px}}\n@media(prefers-reduced-motion:reduce){*{transition:none!important}}\n.navitem{white-space:nowrap;gap:8px;padding:0 10px}.navitem .num{font-size:12px;padding:2px 5px}.cover .portrait{object-fit:cover}.cover img.portrait{height:100%;top:0;background:none}.cover .preview{position:absolute;inset:0;pointer-events:none}.preview video,#preview video{width:100%;height:100%;object-fit:cover}.missing{background:#27283aca;color:white;position:absolute;top:50%;left:50%;translate:-50% -50%;padding:5px 10px;white-space:nowrap;font-size:13px;border-radius:8px}.livepic{display:none}.cover:has(.preview video) .missing{display:none}.foot{padding-bottom:calc(20px + env(safe-area-inset-bottom))}.sub{line-height:1.55}.stats div{min-width:0;overflow-wrap:anywhere}.row .decisions:not(.wide){flex-shrink:0}.row .restore{flex-shrink:0}.hero .spark{width:100%}.flag{flex-shrink:0}\n@media(min-width:996px) and (max-width:1260px){.navitem{font-size:14px;padding:0 7px}}\n@media(max-width:740px){.sort:focus-within{border-color:var(--accent)}.tools .filter{flex-shrink:0}.sub{font-size:13px}.today+.columns .line{padding:10px 0}.today+.columns .line small{font-size:13px}.today+.columns .section{margin-top:16px}.heading .filter{height:38px}.tabs{margin-top:14px}.tools{margin-top:14px}.row .avatar{display:block}.row .blocked{font-size:11px}.row:has(.blocked) .decisions{width:102px}.row:has(.blocked) .blocked{font-size:11px}.cardtext .facts{white-space:nowrap}.slot input{min-width:124px}}\n\n/* ZOE-Patch P2/P3 (Aura, 19.12.2026): Original-Logo und Hinweiszeile */\n.brand.logo{flex-direction:row;align-items:center;gap:10px}.brand.logo img{width:44px;height:44px;border-radius:50%;flex:none}.brand.logo span{display:flex;flex-direction:column;gap:2px}.brand.logo strong{font-size:22px;letter-spacing:.02em}\n#notice{margin:12px var(--pad) 0;padding:10px 14px;border-radius:12px;background:#fff6dd;color:#6b4a0b;font-size:13px;line-height:1.5;overflow-wrap:anywhere}#notice:empty{display:none}\n@media(max-width:995px){.brand.logo img{width:34px;height:34px}.brand.logo strong{font-size:17px}.brand.logo small{font-size:7px}}\n@media(max-width:390px){.brand.logo span{display:none}}\n/* ZOE-Patch P6: veralteter Stand */\n#stale{margin:12px var(--pad) 0;padding:10px 14px;border-radius:12px;background:#ffe8ef;color:#a3122f;font-size:13px;font-weight:bold;line-height:1.5;overflow-wrap:anywhere}#stale:empty{display:none}.stale .live{background:#7b7f90}.stale .pill{background:#eceef3;color:#5b5f70}\n/* Integration 1.4: klickbarer Zaehler \"Jetzt LIVE\" aus Paket 1.3. Farben und Modus kommen aus theme.css/design-1.1.css (ZOE 1.1). */\n.shell .open-team{display:block;width:100%;text-align:left;color:inherit}\n.shell .open-team small,.shell .open-team strong{display:block}\n\n/* Scout 22.12.: schlanke Liste ohne Video, Handy zuerst */\n.scout-list{display:grid;gap:10px}\n.scout-card{display:grid;grid-template-columns:1fr auto;gap:8px 10px;align-items:center;padding:12px;border-radius:14px;background:var(--panel,rgba(127,127,127,.08))}\n.scout-card .person{grid-column:1/-1;display:flex;text-align:left;min-height:44px;background:none;border:0;padding:0;color:inherit}\n.scout-card .person small{display:block;opacity:.75}\n.scout-card .pruef{grid-column:1/-1;font-size:13px;font-weight:bold;padding:4px 10px;border-radius:999px;justify-self:start;white-space:nowrap}\n.scout-card .pruef.frei{background:rgba(40,180,90,.18)}.scout-card .pruef.bound{background:rgba(220,60,60,.18)}.scout-card .pruef.offen{background:rgba(127,127,127,.18)}\n.scout-card .decisions{grid-column:1/-1;justify-self:stretch;display:flex;gap:8px;flex-wrap:wrap}.scout-card .decisions span{display:inline!important;margin-left:4px;font-size:13px;font-weight:bold}.scout-card .decisions button{min-width:44px;padding:0 10px}\n.scout-card .ttlink{grid-column:1/-1;justify-content:flex-start;padding:0;min-height:44px}\n@media (min-width:760px){.scout-list{grid-template-columns:repeat(2,1fr)}}\n@media (min-width:1180px){.scout-list{grid-template-columns:repeat(3,1fr)}}\n\n/* Update 7: eine Zeile je Creator (Handy zuerst, Hell und Dunkel ueber vorhandene Variablen) */\n.scout-rows{display:flex;flex-direction:column;gap:6px}\n.scout-row{display:grid;grid-template-columns:24px 1fr 18px;grid-template-rows:auto auto;column-gap:10px;row-gap:2px;align-items:center;width:100%;min-height:56px;padding:8px 12px;border-radius:12px;border:1px solid var(--bd,rgba(127,127,127,.25));background:var(--panel,transparent);color:inherit;text-align:left}\n.scout-row .sr-flag{grid-row:1/3;display:flex;width:24px;height:18px;overflow:hidden;border-radius:3px}.scout-row .sr-flag svg{width:24px;height:18px}\n.scout-row strong{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.scout-row .sr-meta{grid-column:2;display:flex;flex-wrap:wrap;gap:6px;font-size:12px;opacity:.85;align-items:center}\n.scout-row svg:last-child{grid-row:1/3;grid-column:3;opacity:.6}\n.scout-row .chip{padding:1px 8px;border-radius:999px;background:rgba(127,127,127,.15);font-weight:bold}\n.scout-row .chip.q-neu{background:rgba(40,120,220,.18)}.scout-row .chip.q-backstage{background:rgba(160,90,220,.18)}.scout-row .chip.q-master{background:rgba(40,180,90,.16)}\n@media (min-width:760px){.scout-row{grid-template-columns:24px minmax(160px,1fr) auto 18px;grid-template-rows:auto}.scout-row .sr-flag{grid-row:auto}.scout-row .sr-meta{grid-column:3}.scout-row svg:last-child{grid-row:auto;grid-column:4}}\n\n\n/* Supporter 1.4 (Aura, 20.12.2026): Profilblock und Filterdialog */\n.supwatch{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere;font-weight:600;color:inherit;text-decoration:underline;text-underline-offset:3px}\n.supwatch:focus-visible{outline:2px solid currentColor;outline-offset:2px}\n.support{display:grid;gap:8px;margin:8px 0 4px}.support h4{margin:12px 0 2px;font-size:14px}.supline{display:grid;gap:2px;padding:9px 11px;border:1px solid var(--bd,#e6e7ed);border-radius:11px;background:var(--surface,#fff)}.supline strong{font-size:14px;overflow-wrap:anywhere}.supline small,.support small{font-size:13px;overflow-wrap:anywhere}.supnote{color:var(--dim,#72778a)}.supopts{display:grid;gap:6px}.supopt{justify-content:start;text-align:left;min-height:44px;padding:0 14px;border-radius:11px;border:1px solid #dfe1ea;background:var(--surface,#fff);font-size:14px}.supopt.on{border-color:#dda943;background:#fff5d8;color:#563908;font-weight:bold}\n\n/* Abgleich 1.7: Empfaengerhistorie */\n.sup-euler{margin:12px 0;padding:12px 14px;border:1px solid var(--bd,#e6e7ed);border-radius:14px;background:var(--surface,#fff);font-size:14px}\n.sup-euler>div{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 12px}\n.sup-euler small{display:block;color:var(--dim,#676b80);font-size:13px;overflow-wrap:anywhere}\n.sup-euler .sup-market{display:grid;grid-template-columns:26px minmax(0,1fr);margin-top:9px;padding-top:9px;border-top:1px solid var(--bd,#e6e7ed);overflow-wrap:anywhere}\n.sup-euler .sup-market>div{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 8px}\n.sup-euler .sup-market small+small{flex-basis:100%}\n.sup-euler .sup-market b::before{content:\"\";display:inline-block;width:7px;height:7px;border-radius:50%;margin:0 6px 1px 0;background:#bc7310}\n.sup-euler .sup-market .sup-success::before{background:#128254}\n.suprec summary{cursor:pointer;font-size:13px;margin-top:4px;min-height:44px;display:flex;align-items:center}.suprec small{display:block;padding-left:8px}\n\n/* ZOE 1.1 · Design-Anpassung (Aura, 19.12.2026), geladen NACH ui.css und VOR theme.css.\n   Alle Farben laufen über die Variablen aus theme.css (data-zoe-market / data-zoe-theme\n   am .shell). Alte feste Werte (Lila, Weiß) werden hier überschrieben.\n   Maße laut Übergabe: 14 px Außenabstand, 10 px Lücke, Karten 14–18 px Radius,\n   Bedienflächen mindestens 44 px, DM Sans. */\n:host{font-family:DM,\"DM Sans\",system-ui,sans-serif}\n.shell{--lav:var(--tint);--dim:var(--sub);--bd:var(--line);background:var(--bg);color:var(--ink)}\naside,header,nav,dialog,.foot{background:var(--surface);border-color:var(--line)}\naside>small{color:var(--sub)}\n.navitem{color:var(--sub)}.navitem.on,nav .on{background:var(--tint);color:var(--accent)}\nnav .on{background:transparent}\n.num{background:color-mix(in srgb,var(--ink) 8%,transparent)}.on .num{background:color-mix(in srgb,var(--accent) 18%,transparent)}\n.account{border-color:var(--line)}\n.crumb strong{color:var(--ink)}\n.market,.switch{background:var(--bg);border:1px solid var(--line)}\n.market button,.switch button{color:var(--sub);min-height:40px}\n.market .on,.switch .on{background:var(--tint);color:var(--accent);box-shadow:none}\n.tools .switch{background:var(--bg)}\n.filter,.search,.sort,.square{background:var(--surface);border-color:var(--line);color:var(--sub);min-height:44px}\n.search input{color:var(--ink)}\n.filter svg{color:var(--detail)}.filter b{background:var(--tint);color:var(--accent)}.filter.chosen{background:var(--tint);border-color:var(--accent)}\n.grid article,.rows,.kpis,.empty{background:var(--surface);border-color:var(--line);box-shadow:none}\n.rows>:not(:last-child),.history,.slot,.line:not(:last-child){border-color:var(--line)}\n.pill{background:color-mix(in srgb,var(--hot) 14%,var(--surface));color:var(--hot)}\n.no{background:color-mix(in srgb,var(--hot) 12%,var(--surface));color:var(--hot)}\n.yes{background:color-mix(in srgb,var(--positive) 14%,var(--surface));color:var(--positive)}\n.green{color:var(--positive)}\n.info,.blocked{color:var(--sub)}\n.decisions button,.restore{min-height:44px}\n.restore{color:var(--accent);background:var(--tint)}\n.primary{background:var(--fill);color:var(--onfill)}\n.link,.line>svg:first-child,a{color:var(--accent)}\na{text-decoration:none}a.navitem{color:var(--sub)}a.line{text-decoration:none}\n.line{color:var(--ink)}.line small{color:var(--sub)}\n.highlight{background:var(--tint);color:var(--ink)}\n.stats{background:var(--bg)}\n.slot input,textarea{background:var(--bg);border-color:var(--line);color:var(--ink)}\n.avatar{background:var(--tint)}\n.tabs{border-color:var(--line)}\n#notice{background:var(--tint);color:var(--ink)}\n#stale{background:color-mix(in srgb,var(--hot) 14%,var(--surface));color:var(--hot)}\n.stale .pill{background:var(--bg);color:var(--sub)}\n@media(hover:hover){.navitem:not(.on):hover,.line:hover,.info:hover,.bell:hover,.square:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}.no:hover{background:color-mix(in srgb,var(--hot) 22%,var(--surface))}.yes:hover{background:color-mix(in srgb,var(--positive) 24%,var(--surface))}}\n\n/* Marke: eine Stelle, Originalbild 60 × 60 (theme.css), Name daneben */\n.brand.zoe{flex-direction:row;align-items:center;gap:10px;margin:0 6px 28px;min-width:0}\n.brand.zoe span{display:flex;flex-direction:column;min-width:0}\n.brand.zoe strong{font-size:17px;line-height:1.2;letter-spacing:-.01em;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.brand.zoe small{font-size:13px;font-weight:400;letter-spacing:0;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.zoe-brand{border-radius:6px}\n.zoe-brand[data-failed]{visibility:hidden}\naside .brand.zoe strong{white-space:normal}\n\n/* Kopfzeile: Markenstreifen DE Gold, FR Blau-Weiß-Rot */\nheader{position:relative;border-bottom:0}\nheader::after{content:\"\";position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--fill)}\n[data-zoe-market=\"FR\"] header::after{background:linear-gradient(90deg,var(--fill) 0 33.4%,#fff 33.4% 66.6%,var(--detail) 66.6%)}\n.bell{width:44px;height:44px}\n.dot:after{border-color:var(--surface)}\n\n/* Darstellung unter Mehr */\n.modes{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}\n.modes button{min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--surface);font-weight:bold;color:var(--ink)}\n.modes button[aria-pressed=\"true\"]{background:var(--fill);color:var(--onfill);border-color:var(--fill)}\n\n/* Heute: Tageszahlen + Fokus links, Jetzt live rechts */\n.day{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:22px;margin-top:20px;align-items:start}\n.daycol{min-width:0}\n.daycol>.section:first-child{margin-top:0}\n.hero{background:linear-gradient(135deg,var(--fill),color-mix(in srgb,var(--fill) 76%,#000));color:var(--onfill);border-radius:18px;padding:22px}\n.hero span:last-child{color:inherit;opacity:.86}\n.hero strong{font-size:44px}\n.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));text-align:center;margin-top:12px;padding:16px 8px;gap:4px;border-radius:16px}\n.kpis small{color:var(--sub)}.kpis strong{font-size:22px}\n\n/* Raster: 3–6 Spalten je nach Breite */\n@media(min-width:2000px){.grid{grid-template-columns:repeat(6,minmax(0,1fr))}}\n.grid article{border-radius:16px}\n\n/* Mobil: eine kompakte Leiste oben, fünf Ziele unten */\n@media(max-width:995px){\n header{height:auto;min-height:76px;padding:8px 14px;gap:10px}\n header .brand.zoe{display:flex;margin:0;flex:1;min-width:0}\n nav{background:var(--surface);border-color:var(--line)}\n nav button{color:var(--sub);min-height:55px}\n nav .on{color:var(--accent);background:transparent}\n .right{gap:8px;flex:none}\n .market button{padding:0 10px;height:44px}\n #notice,#stale{margin:10px 14px 0}\n}\n@media(max-width:995px) and (min-width:741px){.day{grid-template-columns:1fr 1fr}}\n@media(max-width:740px){\n :host{--pad:14px}\n .grid{gap:10px}\n .day{grid-template-columns:1fr;gap:0;margin-top:14px}\n .kpis{padding:12px 6px}.kpis strong{font-size:17px}\n .hero{padding:17px}.hero strong{font-size:36px}\n .decisions:not(.wide) button{min-height:44px}\n}\n@media(max-width:390px){\n .brand.zoe small{display:none}\n .brand.zoe strong{font-size:15px}\n .market button{padding:0 8px}\n .right{gap:4px}\n}\n\n/* ZOE 1.5 · Flaggen-Umschalter oben rechts (zoe.js und scout-1.1.js) und Marke ohne Rahmen */\n.market.flags{display:flex;gap:4px;padding:3px;border-radius:12px}\n.market .flag{display:grid;place-items:center;min-width:44px;min-height:44px;height:44px;padding:0 8px;border-radius:9px;background:transparent;border:2px solid transparent}\n.market .flag svg{display:block;border-radius:3px;box-shadow:0 0 0 1px color-mix(in srgb,var(--ink) 22%,transparent)}\n.market .flag:not(.on) svg{opacity:.55}\n.market .flag.on{background:var(--tint);border-color:var(--accent)}\n.market .flag:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.zoe-brand{border-radius:0;background:transparent;object-fit:contain}\n@media(max-width:390px){.market .flag{min-width:44px;padding:0 6px}}\n\n/* ZOE 1.9.4 · Mindestens 44 CSS-Pixel pro Bedienfläche auf Telefon und Tablet. */\n@media(max-width:995px),(pointer:coarse){\n .shell .heading .switch button,.shell .tools .switch button,.shell .section button,\n .shell .pages button,.shell .row>button,.shell .decisions button,.shell .ttlink,\n .shell .tools .sort select,.shell .ownrow .person{\n   min-width:44px;min-height:44px;\n }\n .shell .tools .sort{min-height:46px}\n .shell .grid .decisions:not(.wide){grid-template-columns:minmax(44px,1fr) 44px minmax(44px,1fr)}\n .shell .row>.decisions:not(.wide){flex-shrink:0;grid-template-columns:minmax(44px,1fr) 44px minmax(44px,1fr)}\n .shell .ttlink{padding-block:5px}\n}\n@media(max-width:740px){\n .shell .row>.decisions:not(.wide){grid-template-columns:repeat(2,minmax(44px,1fr));width:94px}\n}\n@media(max-width:995px){\n .shell .main :is(button,input,select,a){scroll-margin-block:calc(84px + var(--safe-t)) calc(74px + var(--safe-b))}\n .shell dialog :is(button,a,input,select){scroll-margin-block:calc(50px + var(--safe-t)) calc(12px + var(--safe-b))}\n}\n@media(min-width:996px) and (pointer:coarse){\n .shell .grid .decisions:not(.wide){grid-template-columns:minmax(44px,1.4fr) 44px minmax(44px,1fr)}\n .shell .row>.decisions:not(.wide){grid-template-columns:minmax(44px,1.4fr) 44px minmax(44px,1fr)}\n .shell .grid .decisions:not(.wide) span{overflow-wrap:anywhere}\n}\n/* Tablet im Querformat verwendet bereits die Desktop-Seitenleiste. */\n@media(min-width:996px) and (pointer:coarse){\n .shell .main header{height:auto;min-height:calc(74px + var(--safe-t));padding-top:var(--safe-t)}\n .shell aside{padding-top:calc(30px + var(--safe-t));padding-bottom:calc(18px + var(--safe-b))}\n}\n#notice summary{cursor:pointer;min-height:44px;line-height:1.4;padding-block:12px}\n\n/* ZOE 1.4 · Dashboard Heute (Agent 01, 20.12.2026). Geladen nach design-1.1.css, vor theme.css.\n   Nur Variablen aus theme.css, keine festen Farben außer der Prognose-Strichlinie. */\n.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:10px}\n.tile{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:3px;min-width:0}\n.tile>small:first-child{color:var(--sub);font-size:13px}\n.tile strong{font-size:24px;line-height:1.15;letter-spacing:-.01em;color:var(--ink);overflow-wrap:anywhere}\n.tile.miss strong{color:var(--sub)}\n.tile .why,.why{color:var(--sub);font-size:12px;line-height:1.35}\n.tags{display:flex;gap:4px;flex-wrap:wrap}\n.kind{font-style:normal;font-size:11px;font-weight:700;letter-spacing:.02em;padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--ink) 8%,transparent);color:var(--sub)}\n.hero .kind{background:color-mix(in srgb,var(--onfill) 20%,transparent);color:inherit;margin-left:6px}\n.k-ist{background:var(--tint);color:var(--accent)}\n.k-prognose{background:transparent;border:1px dashed var(--sub);color:var(--ink)}\n.k-bezug{background:color-mix(in srgb,var(--ink) 6%,transparent)}\n.k-round{background:color-mix(in srgb,var(--hot) 12%,var(--surface));color:var(--hot)}\n.k-zero{background:color-mix(in srgb,var(--positive) 14%,var(--surface));color:var(--positive)}\n.srcline{margin-top:10px;font-size:13px;color:var(--sub);padding:8px 12px;border-radius:12px;background:var(--surface);border:1px solid var(--line)}\n.srcline.old{background:color-mix(in srgb,var(--hot) 10%,var(--surface));color:var(--hot);border-color:transparent}\n.pots{background:var(--surface);border:1px solid var(--line);border-radius:16px;overflow:hidden;margin-bottom:8px}\n.pots>div{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr);gap:8px;padding:12px 14px;align-items:center;font-variant-numeric:tabular-nums}\n.pots>div:not(:last-child){border-bottom:1px solid var(--line)}\n.pots>div>span:not(:first-child){text-align:right}\n.pothead{font-size:12px;color:var(--sub);font-weight:700;text-transform:uppercase;letter-spacing:.04em}\n.pots .prog{color:var(--sub)}\n.potsum{font-weight:700}.potsum .prog{color:var(--ink)}\n@media(max-width:740px){\n .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}\n .tile{padding:10px 12px}.tile strong{font-size:20px}\n .pots>div{padding:11px 12px;font-size:14px}\n}\n.pots .why{display:block;font-weight:400}\nbutton.tile{font:inherit;text-align:left;cursor:pointer;min-height:44px}\nbutton.tile:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n/* ZOE 1.5 · Burger links oben (immer sichtbar, 44 px) und Logo als Knopf zum Dashboard */\nheader .burger{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink);margin-right:4px}\nheader .burger:focus-visible,.brand.home:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.brand.home{background:transparent;border:0;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer}\n@media(min-width:996px){header .burger{display:none}}\n.loading{color:var(--sub);padding:12px 0}\n\n/* 2212 · Aktualisieren-Knopf neben Hell/Dunkel, dreht sich während des Abrufs */\nheader .reload{width:44px;height:44px;display:grid;place-items:center;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink)}\nheader .reload.busy svg{animation:zoe-spin 1s linear infinite}\n@keyframes zoe-spin{to{transform:rotate(360deg)}}\n@media(prefers-reduced-motion:reduce){header .reload.busy svg{animation:none;opacity:.5}}\n\n/* Update 7 · Dashboard \"Heute\" (22.12.2026). Optik nach Designreferenz Dashboard 8 (_d8), nur\n   Variablen aus theme.css (hell/dunkel, DE/FR). Desktop zwei Spalten ca. 60/40, mobil eine Spalte\n   in der Reihenfolge 1 Metriken, 2 Anreize, 3 Jetzt LIVE, 4 Fokus, 5 Backstage, 6 Scouting.\n   Kompakt, Touchflaechen mindestens 44 px. */\n.day.u7{display:flex;flex-direction:column;gap:14px;margin-top:14px}\n.day.u7>.daycol{display:contents}\n@media(min-width:996px){\n .day.u7{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:16px;align-items:start}\n .day.u7>.daycol{display:flex;flex-direction:column;gap:16px;min-width:0}\n}\n.u7-sec{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:6px 16px 14px;min-width:0}\n.u7-sec>.section{margin:0 0 6px;min-height:44px}\n.u7-sec>.section h2{font-size:18px;letter-spacing:-.02em}\n.u7-sec>.section h2 button{font:inherit;color:inherit;background:none;border:0;padding:0;min-height:44px;cursor:pointer}\n.u7-sec .rows{border:0;background:transparent;padding:0;border-radius:0}\n.u7-sec .line{min-height:44px}\n.u7-off{color:var(--sub);font-size:14px;margin:4px 0 2px}\n/* 1 Metriken: Welle ist reine Deko (kein Messwert) */\n.u7-hero{position:relative;overflow:hidden;gap:6px}\n.u7-hero::after{content:\"\";position:absolute;right:-40px;bottom:-30px;width:60%;height:90px;pointer-events:none;opacity:.35;\n background:radial-gradient(60% 40px at 50% 100%,color-mix(in srgb,var(--onfill) 60%,transparent),transparent 70%)}\n.u7-hero>*{position:relative;z-index:1}\n.u7-cmp{font-size:13px;opacity:.92}\n.u7-cmp b{font-weight:700;margin-right:4px}\n.u7-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-top:10px}\n.u7-kpis .tile strong{font-size:22px}\n/* 2 Anreize: drei schmale Zeilen */\n.u7-inc{display:flex;flex-direction:column}\n.u7-incrow{padding:8px 0;display:flex;flex-direction:column;gap:3px}\n.u7-incrow:not(:last-child){border-bottom:1px solid var(--line)}\n.u7-inchead{display:flex;justify-content:space-between;align-items:baseline;gap:8px}\n.u7-inchead b{font-size:17px;font-variant-numeric:tabular-nums}\n.u7-incrow small{color:var(--sub);font-size:12px}\n.u7-bar{display:block;height:6px;border-radius:6px;background:var(--line);overflow:hidden;margin-top:3px}\n.u7-bar u{display:block;height:100%;border-radius:6px;background:var(--accent);text-decoration:none}\n/* 4 Fokus */\n.u7-task{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;flex-wrap:wrap}\n.u7-task:not(:last-child){border-bottom:1px solid var(--line)}\n.u7-task.big{background:var(--tint);border-radius:14px;padding:12px 14px;border:0}\n.u7-taskmain{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 180px}\n.u7-task.big .u7-taskmain strong{font-size:17px}\n.u7-val{font-size:14px;color:var(--ink)}\n.u7-val b{font-size:20px}\n.u7-taskbtns{display:flex;gap:8px;flex-wrap:wrap}\n.u7-act,.u7-done{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;min-width:44px;padding:0 14px;border-radius:12px;font:inherit;font-weight:700;font-size:14px;cursor:pointer;text-decoration:none}\n.u7-act{background:var(--accent);color:var(--surface);border:0}\n.u7-done{background:transparent;color:var(--ink);border:1px solid var(--line)}\n.u7-act:focus-visible,.u7-done:focus-visible,.u7-more summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.u7-more summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:var(--accent);font-weight:700}\n/* 5 Backstage */\n.u7-count{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:var(--tint);color:var(--accent);font-size:13px}\n.u7-red{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:#d82749;color:#fff;font-size:13px}\n.u7-all{margin-left:auto;color:var(--accent);font-weight:700;font-size:13px;white-space:nowrap}\n.u7-gone{color:var(--hot)}\n.u7-notice{display:flex;flex-direction:column;gap:3px;padding:10px 0}\n.u7-notice small{color:var(--sub)}\ndialog.u7-leads .search{margin:8px 0}\n@media(max-width:740px){\n .u7-sec{padding:4px 12px 12px}\n .u7-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}\n .u7-kpis .tile strong{font-size:19px}\n .u7-all{display:none}\n}\n/* kompakt: alle Tageskennzahlen sichtbar, aber dicht */\n.day.u7{align-items:stretch}\n.u7-sec .tiles,.u7-kpis{grid-template-columns:repeat(auto-fill,minmax(122px,1fr));gap:8px;margin-top:8px}\n.u7-sec .tile{padding:8px 10px;gap:1px;border-radius:12px}\n.u7-sec .tile strong,.u7-kpis .tile strong{font-size:19px}\n.u7-sec .tile>small:first-child{font-size:12px}\n.u7-sec .tile .why{font-size:11px}\n.u7-sec .srcline{margin-top:8px;padding:6px 10px;font-size:12px}\n.u7-cmphead{margin:10px 0 0;font-size:12px;color:var(--sub)}\n@media(max-width:740px){.u7-sec .tiles,.u7-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}\ndialog.u7-leads .search{display:flex;align-items:center;gap:8px;width:100%;min-height:44px}\ndialog.u7-leads .search input{flex:1;min-width:0;width:100%}\n/* Hotfix 7.1.5 (A8): roter Zaehler an der Kopf-Glocke */\n.u7-bell{position:relative}.u7-bellnum{position:absolute;top:2px;right:0;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#d82749;color:#fff;font-size:11px;line-height:18px;text-align:center;font-weight:700}\n/* Hotfix 7.1.6: veraltete Tageswerte gedimmt und markiert */\n.u7-kpis.old{opacity:.6}.kind.k-old,.hero .kind.k-old{background:#d82749;color:#fff}\n\n/* Auf schmalen Geräten bleibt der lokale Abruf verfügbar, bis der zentrale Knopf\n   eingehängt ist. Dieser lädt ebenfalls die Ansicht neu. Nur ZOE Admin. */\n@media(max-width:389px){\n .shell .main header .right .market .flag{width:44px;min-width:44px}\n}\n@media(max-width:359px){\n .shell .main header div.right,.shell .main header .right .market.flags{gap:0}\n .shell .main header:has(.market.flags){gap:0}\n}\n\n/* Mehr auch bei Supporter-Hinweisen erreichbar halten. Ist für beide Glocken\n   nicht genug Platz, wechselt die Bediengruppe als Ganzes in die zweite Zeile. */\n@media(max-width:550px){\n .shell .main header:has([data-a=\"alerts\"]){flex-wrap:wrap;height:auto}\n .shell .main header .right:has([data-a=\"alerts\"]){flex-shrink:0}\n}\n/* ABNAHME-0528: In allen Breiten nur ein Aktualisieren-Knopf. Der lokale Knopf verschwindet erst,\n   wenn der zentrale Knopf wirklich im Platzhalter steckt; vorher und nach dessen Entfernen bleibt er.\n   Maßgeblich ist der zentrale Knopf selbst (Attribut vom Beobachter in ui.js), nicht ein beliebiger Inhalt im Platzhalter.\n   FEHLERABSCHLUSS-0559: kein :has mehr, WebKit rechnet es nach dem Einhängen nicht neu (zwei Knöpfe auf dem iPhone). */\n.shell .main header .right [data-refresh-slot][data-refresh-docked] + .reload{display:none}\n\n/* REGEL-0646: Tageswert über 12 bis 25 Min. alt, Alter deutlich (Bernstein, Kontrast 5:1 auf Weiß) */\n.kind.k-age,.hero .kind.k-age{background:#b45309;color:#fff}\n/* REGEL-0646: Markierungen (Alter, veraltet, unplausibel, gerundet) brechen um statt abgeschnitten zu werden;\n   die Kachel hat overflow:hidden, ein Warnhinweis darf nie unsichtbar sein. */\n.hero.u7-hero>span:first-child{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;max-width:100%}\n\n/* B4 (AUFTEILUNG-2212): Tageskennzahlen gleichmäßig. Desktop alle in einer Reihe statt 4+1;\n   schmal zwei Spalten, eine übrige Kachel nimmt die volle Breite statt einer Lücke (2+2+1). */\n.u7-kpis{grid-template-columns:repeat(auto-fit,minmax(112px,1fr))}\n@media(max-width:740px){\n .u7-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}\n .u7-kpis>.tile:last-child:nth-child(odd),.u7-sec .tiles>.tile:last-child:nth-child(odd),.u7-sec .tiles>button:last-child:nth-child(odd){grid-column:1/-1}\n}\n/* B3 (AUFTEILUNG-2212): Trefferflächen mindestens 44 px, auch am Desktop (Tag/Monat, Raster/Liste,\n   Überschrift und Link \"Alle ansehen\" der Karte Jetzt LIVE). Farben unverändert. */\n.switch [data-a=\"day\"],.switch [data-a=\"month\"],.switch [data-a=\"grid\"],.switch [data-a=\"list\"]{min-height:44px;min-width:44px}\n.u7-sec .section h2 [data-a=\"go-own\"],.u7-sec .section>[data-a=\"go-own\"]{min-height:44px;display:inline-flex;align-items:center}\n/* POSTFACHDESIGN-2224: Jetzt LIVE als kompakte Zeile über die volle Breite (Farben aus den Variablen).\n   Spezifischer als .shell .open-team (ui.css), das sonst display:block setzt. */\n.shell .u7-liverow.open-team{display:flex;flex-wrap:wrap;justify-content:flex-start;align-items:center;row-gap:2px;gap:10px;width:100%;min-height:44px;margin-top:8px;padding:8px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);text-align:left;font:inherit}\n.shell .u7-liverow.open-team small,.shell .u7-liverow.open-team strong{display:inline}.shell .u7-liverow.open-team strong{font-size:19px}.shell .u7-liverow.open-team .tags{display:inline-flex;gap:4px;flex-wrap:wrap}\n.shell .u7-liverow.open-team .why{margin-left:auto}\n.shell .u7-liverow.open-team svg{flex:none}\n/* Codex-P2 (B3/B4): Spaltenzahl nach Anzahl der Kennzahlen, damit auch bei mittleren Breiten kein 4+1 entsteht */\n@media(min-width:741px){.u7-kpis:has(>.tile:nth-child(4):last-child){grid-template-columns:repeat(4,minmax(0,1fr))}.u7-kpis:has(>.tile:nth-child(5):last-child){grid-template-columns:repeat(5,minmax(0,1fr))}.u7-kpis:has(>.tile:nth-child(6):last-child){grid-template-columns:repeat(3,minmax(0,1fr))}}\n/* TEAMCHECK-2226: Messzeit der LIVE-Karte, Vergleichshinweis, Filterzeile (Farben aus den Variablen, volle Deckkraft) */\n.u7-stand,.u7-cmpnote{margin:4px 0 0;font-size:12px;color:var(--sub)}\n/* Paket 118: Team-LIVE-Stand je Markt, ruhig (keine Warnfarbe), Marktkürzel hervorgehoben */\n.u7-teamstand .u7-stand b{color:var(--ink);font-weight:600}\n.ownfilter{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:8px 0;padding:8px 12px;border:1px solid var(--line);border-radius:12px}\n.ownfilter small{color:var(--sub)}.ownfilter [data-a=clear]{min-height:44px;margin-left:auto}\n/* TEAMCHECK B7/R15: Rand des Suchfelds als Bedienelement mindestens 3:1 (vorher 1,28 hell, 1,72 dunkel) */\n.shell label.search{border-color:color-mix(in srgb,var(--sub) 72%,var(--surface))}\n\n.creator-detail {font-variant-numeric:tabular-nums;overflow-wrap:anywhere}\n.creator-detail dl {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:14px;background:var(--bg);border-radius:14px}\n.creator-detail dt,.creator-detail p {font-size:13px;color:var(--sub)}\n.creator-detail dd {margin:3px 0 0;font-weight:700}\n.creator-detail ul {margin:6px 0;padding:0;list-style:none}\n.creator-detail li {padding:10px 0;border-bottom:1px solid var(--line);font-size:14px}\n.creator-detail li>div {display:flex;align-items:baseline;justify-content:space-between;gap:4px;flex-wrap:wrap}\n.creator-detail li span {color:var(--accent);font-size:12px}\n.creator-detail small {display:block;margin:4px 0;font-size:13px}\n.creator-detail summary {cursor:pointer;padding:12px 0;color:var(--accent)}\n/* ZOE 1.6: Link LIVE auf TikTok in der Kachel (Einbetten blockiert) */\n.ttlink{display:flex;align-items:center;justify-content:center;gap:5px;min-height:40px;padding:0 10px 10px;font-size:13px;font-weight:bold;color:var(--accent)}\n/* B3: einklappbare Diagnose im Hinweis */\n.more-notice{margin-top:6px}.more-notice summary{cursor:pointer;font-weight:bold;min-height:32px;display:flex;align-items:center}\n\n/* Meine Creator 1.4 (Aura, 20.12.2026): Tabelle eigener LIVEs, Listenzustand, Backstage-Panel */\n.ownlist{display:grid;gap:3px;padding:11px 14px;border-radius:12px;margin:0 0 12px;border:1px solid}.ownlist.ok{background:#e9f8f0;border-color:#a8e0c5;color:#0d5b3c}.ownlist.warn{background:#fff4dc;border-color:#e9c46a;color:#6b4a05}.ownlist small{font-size:13px;color:inherit}\n.ownrows{display:grid;gap:10px}.ownrow{display:grid;grid-template-columns:minmax(150px,1.2fr) 3fr auto;gap:12px;align-items:center;padding:12px 14px;border-radius:14px;border:1px solid var(--bd,#e6e7ed);background:var(--surface,#fff)}\n.owncells{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.owncell{display:grid;gap:1px;min-width:0}.owncell small{font-size:12px;color:var(--dim,#72778a)}.owncell strong{display:flex;align-items:center;gap:4px;font-size:15px}.ownnote{font-size:11.5px;line-height:1.3;color:var(--dim,#72778a);overflow-wrap:anywhere}\n.ownbs{min-height:40px;padding:0 12px;border-radius:10px;background:var(--lav,#efeaff);color:var(--accent,#5b4bdb);font-size:13px;font-weight:bold;gap:6px;white-space:nowrap}\ndialog.bsdialog{width:min(1200px,96vw);max-width:96vw}.bspanel{display:grid;gap:8px}.bsbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.bsbar .primary{min-height:44px;padding:0 16px}.bspanel iframe{display:block;width:100%;height:72dvh;border:0;border-radius:10px;background:#111}\n@media(max-width:740px){.ownrow{grid-template-columns:1fr;gap:8px}.owncells{grid-template-columns:repeat(2,minmax(0,1fr))}.ownbs{width:100%}dialog.bsdialog{width:100vw;max-width:100vw}.bspanel iframe{height:68dvh}}\n\n.ownrows.room-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,315px),1fr))}\n.room-grid .ownrow{grid-template-columns:minmax(0,1fr);align-content:start}\n.room-grid .owncells{grid-template-columns:repeat(2,minmax(0,1fr))}\n.ownrow .room-actions{display:grid;gap:6px;min-width:0}\n.ownrow .room-actions .ownbs{min-height:44px;background:var(--ink);color:var(--surface);font-size:15px}\n.ownrow .person strong{overflow-wrap:anywhere}\n.ownrow .person,.ownrow .person>div{min-width:0}\n.ownrow .room-actions a{border-radius:10px}\n/* Karten-Korrektur: Kennzeichnung gerundet/berechnet/Teilwert und Messzeit je Wert im Profil */\n/* Folgeauftrag P1: Kennzeichnung als eigene Zeile unter dem Wert, kein <em> (\".facts em\" = Trennstrich), kein nowrap */\n.dnote{display:block;font-size:11px;font-weight:600;line-height:1.2;opacity:.8;white-space:normal;overflow-wrap:normal}\n/* Zeile/Dashboard: Raster statt Flex. Breite = Wertzeile; die Kennzeichnung bricht an Leerzeichen um\n   (width:min-content) und verbreitert .stat hoechstens auf ihr laengstes Wort. */\n.stat.marked{display:grid;grid-template-columns:auto auto;column-gap:5px;row-gap:0;justify-content:end;align-items:center}\n.stat.marked .dnote{grid-column:1/-1;justify-self:end;width:min-content;min-width:100%;text-align:right}\n.cardtext .dnote{margin-top:2px;color:#fff;opacity:.9;text-shadow:0 1px 3px #0009}\n.stats .stand{display:block;font-size:11px;opacity:.7;margin-top:2px;overflow-wrap:anywhere}\n\n/* Pro Wrapper, im Shadow DOM am inneren Wurzelelement einbinden. */\n[data-zoe-theme]{--bg:#f6f7fa;--surface:#fff;--ink:#151619;--sub:#565b68;--line:#d8dce4;--hot:#b9233e;--positive:#087257;color:var(--ink);background:var(--bg);color-scheme:light}\n[data-zoe-market=\"DE\"]{--accent:#875608;--fill:#f1c35b;--onfill:#231909;--tint:#fff6df;--detail:#a96906}\n[data-zoe-market=\"FR\"]{--accent:#184fc0;--fill:#154abf;--onfill:#fff;--tint:#eef4ff;--detail:#c6273d}\n[data-zoe-theme=\"black\"]{--bg:#090a0d;--surface:#15161b;--ink:#f7f8fb;--sub:#babfcb;--line:#363943;--hot:#ff8195;--positive:#58dbb8;color-scheme:dark}\n[data-zoe-theme=\"black\"][data-zoe-market=\"DE\"]{--accent:#ffd479;--tint:#302718;--detail:#eeb851}\n[data-zoe-theme=\"black\"][data-zoe-market=\"FR\"]{--accent:#91b9ff;--fill:#8fb7ff;--onfill:#0a1a39;--tint:#152743;--detail:#ff7788}\n[data-zoe-theme] .zoe-brand{object-fit:contain;display:block;width:60px;height:60px;background:transparent;flex:none;filter:none;opacity:1;mix-blend-mode:normal}\n[data-zoe-theme] :focus-visible{outline:3px solid var(--accent);outline-offset:3px}\n/* Paket 101 L1: .rows schneidet mit overflow:hidden ab; Fokusrahmen der Zeilen deshalb nach innen (ganz sichtbar, kein waagerechtes Scrollen) */\n[data-zoe-theme] .rows>:focus-visible{outline-offset:-3px;border-radius:15px}\n\n/* Original-WebP vollständig auf dem Hintergrund des Motivs. Keine Bildmaske. */\n.shell .brand.zoe {\n  color:#fff; background:linear-gradient(100deg,#000 43%,#16161a);\n  border-radius:14px; padding:5px 9px 5px 5px; gap:9px;\n  justify-content:flex-start; text-align:left; flex-shrink:0;\n}\n.shell aside .brand.zoe{margin:0 0 22px; min-height:84px}\n.shell .brand.zoe .zoe-brand{width:72px;height:72px;object-fit:contain;flex:none}\n.shell .brand.zoe strong{display:flex;align-items:center;color:#fff;line-height:1.15;font-size:21px;letter-spacing:.01em}\n.shell .brand.zoe small{color:#e5e5ea;letter-spacing:0;font-size:13px;font-weight:500;line-height:1.45}\n.shell .brand.zoe .gold-star{display:block;width:.88em;height:.88em;margin:0 0 0 .16em;color:#edb938;fill:#edb938}\n.shell header .appearance,.shell header .menu-open{width:44px;height:44px;flex:none;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink)}\n.shell header .appearance svg{width:21px;height:21px}\n.shell .appearance[aria-pressed=false] .sun,.shell .appearance[aria-pressed=true] .moon{display:none}\n.shell header .appearance:hover,.shell header .menu-open:hover{background:var(--tint)}\n.shell header .menu-open{display:none}\n.shell header .right{gap:8px;margin-left:auto}\n@media(max-width:995px){\n .shell header{gap:8px;padding:8px 10px;justify-content:flex-start}\n .shell header .menu-open{display:flex}\n .shell header .brand.zoe{flex:0 1 auto;padding:3px 9px 3px 3px;gap:6px;border-radius:11px}\n .shell header .brand.zoe .zoe-brand{width:52px;height:52px}\n .shell header .brand.zoe strong{font-size:16px}\n .shell header .brand.zoe small{font-size:11px}\n .shell header .right{gap:4px}\n}\n@media(max-width:429px){\n .shell header{padding:7px 6px;gap:4px;min-height:68px}\n .shell header .brand.zoe{padding:0}\n .shell header .brand.zoe span{display:none}\n .shell header .brand.zoe .zoe-brand{width:50px;height:50px;border-radius:8px}\n .shell header .right{gap:2px}\n .shell header .right .demo{display:none}\n .shell header .market.flags{padding:0;gap:2px}\n .shell header .market .flag{width:44px;min-width:44px;padding:0}\n .shell header .bell{width:44px}\n}\n@media(min-width:359px) and (max-width:429px){\n .shell header .brand.zoe span{display:flex;padding-right:6px}\n .shell header .brand.zoe strong{font-size:14px}\n .shell header .brand.zoe small{display:none}\n}\n\n@media(max-width:740px){.shell .tools{flex-wrap:wrap}.shell .tools .switch{display:flex}.shell .tools .switch button{min-width:44px;min-height:44px}}\n\n/* 1.6.2 · Mobile Navigation, iPhone mit und ohne Homescreen-Installation */\n:host{min-width:0;max-width:100%}\n.shell{--safe-t:env(safe-area-inset-top,0px);--safe-b:env(safe-area-inset-bottom,0px);--safe-l:env(safe-area-inset-left,0px);--safe-r:env(safe-area-inset-right,0px)}\n.shell .main,.shell .right,.shell .line div,.shell .navitem,.shell .navset,.shell .heading,.shell .person div{min-width:0}\n.shell .line div,.shell .navitem,.shell .heading h1,.shell .bigperson h2,.shell .person strong{overflow-wrap:anywhere;white-space:normal}\n.shell .navitem{height:auto;min-height:46px;line-height:1.2}\n.shell .navitem svg,.shell .line svg{flex:none}\n.shell .navitem .num{flex-shrink:0}\n.shell .heading{flex-wrap:wrap}\n.shell dialog{padding-top:calc(20px + var(--safe-t));padding-left:calc(18px + var(--safe-l));padding-right:calc(18px + var(--safe-r));padding-bottom:calc(18px + var(--safe-b));overflow-y:auto}\n.shell dialog .modalbar{position:sticky;top:calc(-20px - var(--safe-t));padding-top:var(--safe-t);margin-top:calc(0px - var(--safe-t));z-index:3;background:var(--surface)}\n.shell dialog .modalbar .square{width:44px;min-height:44px;flex-shrink:0}\n.shell dialog .foot{bottom:calc(-18px - var(--safe-b))}\n/* ZOE-Patch: Auch Tablets mit Seitenleiste brauchen volle Touch-Ziele. */\n.shell .tabs button{min-height:44px}\n@media(max-width:995px){\n .shell .main{padding-left:var(--safe-l);padding-right:var(--safe-r)}\n .shell header{position:sticky;top:0;z-index:5;height:auto;padding-top:calc(8px + var(--safe-t));background:var(--surface)}\n .shell nav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));align-items:stretch;padding-left:var(--safe-l);padding-right:var(--safe-r)}\n .shell nav button{min-width:0;width:100%;padding:0 1px;line-height:1.15;letter-spacing:-.02em;font-size:clamp(10px,2.95vw,12px);white-space:normal;overflow-wrap:anywhere}\n .shell .tools .filter,.shell .tools .search,.shell .tools .sort{min-height:44px}\n .shell .tools .sort select{min-width:44px;font-size:16px}\n .shell .tools .switch button{padding-inline:7px;min-width:44px}\n .shell .tools .search input,.shell dialog input,.shell dialog textarea{font-size:16px}\n .shell .tabs{flex-wrap:wrap}\n .shell #body{scroll-margin-top:calc(84px + var(--safe-t))}\n}\n@media(max-width:440px){\n .shell .tools{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:7px}\n .shell .tools .grow{display:none}\n .shell .tools .search{grid-column:1/-1;width:100%;min-width:0}\n .shell .tools .filter{justify-self:start;max-width:100%}\n .shell .tools .sort{justify-self:end;width:44px;max-width:44px;min-width:0;overflow:hidden}\n /* WebKit bemisst die Auswahl sonst nach dem längsten Eintrag (\"Diamanten ↓ meiste zuerst\"), die Zeile läuft über */\n .shell .tools .sort select{width:44px;max-width:44px}\n .shell .tools .switch{justify-self:end}\n .shell .tools .switch button{padding-inline:4px}\n .shell .tools .filter b{display:none}\n .shell .section{flex-wrap:wrap}\n}\n@media(max-width:359px){\n .shell .tools .filter{font-size:12px;padding:0 5px}\n .shell nav button{font-size:10px}\n .shell .grid{grid-template-columns:minmax(0,1fr)}\n}\n@media(max-height:500px) and (orientation:landscape){\n .shell header{position:relative}\n}\n\n/* ZOE LIVE: primary link outside profile and decision buttons. */\n.shell .zoe-live-link{display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;background:var(--tint);color:var(--accent);font-weight:650;font-size:14px;text-decoration:none;padding:6px 4px;line-height:1.2}\n.shell .zoe-live-link:hover{text-decoration:underline}\n.shell dialog .zoe-live-link{border-radius:12px;margin:10px 0}\n.shell dialog.room-test-dialog{width:min(100%,760px)}\n.shell .room-test iframe{display:block;width:100%;height:62dvh;border:1px solid var(--line);border-radius:12px}\n.shell .room-test p{overflow-wrap:anywhere}\n.shell .room-help{font-size:14px;color:var(--sub)}\n\n/* Keep controls together, including on 320px screens. */\n.shell header [data-refresh-slot]{display:contents}\n.shell header [data-zoe-refresh]{background:var(--surface);color:var(--ink);border-color:var(--line)}\n.shell header [data-zoe-refresh]:hover{background:var(--tint)}\n@media(max-width:550px){\n /* Bei fester Scrollleiste kann die nutzbare Breite kleiner als der Media Query sein.\n    Nur bei Platzmangel rutscht die Bediengruppe geschlossen in eine zweite Zeile. */\n .shell .main header{flex-wrap:wrap;height:auto;gap:4px;padding-inline:calc(6px + var(--safe-l)) calc(6px + var(--safe-r))}\n .shell .main header .right{flex-shrink:0}\n .shell header .brand.zoe span{display:none}\n .shell header .brand.zoe{padding:0;min-width:44px;min-height:44px}\n .shell header .right{gap:2px}\n .shell header .bell{width:44px;min-height:44px}\n}\n@media(max-width:359px){\n .shell .main header{gap:1px;padding-inline:2px}\n .shell header .right,.shell .market.flags{gap:0}\n .shell .market.flags{padding:1px}\n .shell header .brand.zoe .zoe-brand{width:44px;height:44px}\n}\n\n/* 2212 · 375 px: mit dem Aktualisieren-Knopf wurde der Kopf zu breit (Glocke ragte heraus).\n   Unter 390 px: „ZOE★“ mit goldenem Stern bleibt, nur „Star Agency/France“ entfällt, engere\n   Abstände, Flaggen 40 × 44 px. Am Ende des letzten Stylesheets, weil Update 7 die Kopfzeile\n   in mehreren späteren Regeln setzt (gilt für zoe.js und scout-1.1.js). */\n@media(max-width:389px){\n .shell .main header{padding-inline:calc(2px + var(--safe-l, 0px)) calc(2px + var(--safe-r, 0px));gap:2px}\n .shell .main header .right{gap:2px}\n .shell .main header .brand.zoe small{display:none}\n .shell .main header .market.flags{padding:0;gap:2px}\n .shell .main header .market .flag{width:40px;min-width:40px;padding:0}\n}\n";
// Uses the shell's esc(), fmt() and time() helpers. Dates are source timestamps.
function creatorDetailPanel(detail,sourceState,roomWs) {
  if (!detail) return '';
  const clock = new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  const instant = stamp => esc(clock.format(stamp));
  const flag = v => v == null ? '–' : v ? 'Ja' : 'Nein';
  const fact = (name, value) => '<div><dt>'+name+'</dt><dd>'+esc(value)+'</dd></div>';
  const o = detail.official;
  const official = detail.own===false ? '' : o ? '<h3>Entwicklung · '+esc(o.month)+'</h3><small>Backstage · '+instant(o.at)+' Uhr</small>'+
    '<dl>'+fact('LIVE-Zeit',time(o.liveMinutes))+fact('Diamanten (Monat)',fmt(o.diamonds))+fact('Agenturanteil USD',o.revenueUsd==null?'–':Number(o.revenueUsd).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}))+fact('Gültige Tage',fmt(o.validDays))+
    fact('Liga',o.league || '–')+fact('Star Creator',flag(o.starCreator))+
    fact('LIVE Pro',flag(o.livePro))+fact('Graduierungen',fmt(o.graduations))+'</dl>'+(o.league==null&&o.starCreator==null&&o.livePro==null&&o.graduations==null?'<small>Liga, Star Creator, LIVE Pro und Graduierung fehlen noch (Teamliste mit stabiler ID offen).</small>':'') :
    '<small>Monatswerte und Status aus Backstage fehlen noch.</small>';
  const rows = detail.history.map(r => {
    const state = r.state==='ended'?'Ende gemeldet':r.state==='live'?'LIVE gemeldet':'Status unklar';
    return '<li><div><b>'+(r.start==null?'Start unbekannt':'Start '+instant(r.start))+'</b>'+
      (r.minutesAtObservation==null?'':'<span>'+time(r.minutesAtObservation)+' bis zur Meldung</span>')+'</div>'+
      '<small>'+esc(r.source)+' · '+state+' · '+instant(r.at)+'</small>'+
      (r.diamonds==null?'':'<small>'+fmt(r.diamonds)+' Diamanten berechnet (Geschenke × Katalogpreis)'/* 7.1.9: kein Messwert */+(r.partial?' (Teilwert)':'')+' · '+instant(r.measured)+'</small>')+'</li>';
  });
  // H2: Belegte Geschenke bleiben sichtbar, bei Ausfall ist eine Null nicht belastbar.
  // HISTORIE-2307 + Folgecommit (Pruefer A/B): Kopfzeile trennt Creator-Geschenke, Eintritte, Raumgeschenke
  // (Empfaenger offen) und Geschenke an Gaeste. Nur endliche positive Zahlen zaehlen; bei inaktiver Quelle traegt
  // jede Zahl den Vorbehalt. Ohne Zahl: echte 0 bleibt 0, ein fehlender Wert zeigt '–' (keine erfundene Null).
  const sup=detail.support||{};
  const zahl=v=>typeof v==='number'&&Number.isFinite(v)&&v>0?v:0;
  const total=sup.giftTotal,gifts=zahl(total),visits=zahl(sup.visitTotal),room=zahl(sup.inRoomTotal),guest=zahl(sup.unassigned?.guest);
  const teil=sourceState==='inactive'?' (unvollständig)':'';
  const ereig=n=>fmt(n)+(n===1?' Geschenkereignis':' Geschenkereignisse');
  const counts=[
    gifts?ereig(gifts)+teil+' an den Creator':'',
    visits?fmt(visits)+(visits===1?' Eintritt':' Eintritte')+teil:'',
    room?ereig(room)+' im Raum (Empfänger offen)'+teil:'',
    guest?ereig(guest)+' an Gäste'+teil:'',
    sourceState==='inactive'?'Erfassung '+esc(supWhy(roomWs).k):''
  ].filter(Boolean);
  const summary=sourceState==='missing'||sup.state==='missing'?'Daten fehlen'
    :counts.join(' · ')||(total===0?'0':'–')+' Geschenkereignisse';
  const tips = (!detail.connected?'Raumdaten nicht verbunden.':detail.ambiguous?'Widersprüchliche Einträge ausgeblendet.':rows.length?'':'Kein bestätigter Raum im geladenen Zeitraum.');
  return '<section class="creator-detail" aria-label="Creator-Entwicklung">'+official+
    (detail.support?'<details><summary>Supporter-Historie · 30 Tage · '+summary+'</summary>'+supportBlock({supporter:detail.support},sourceState,roomWs)+'</details>':'')+
    '<h3>Raummeldungen · '+(detail.days===30?'letzte 30 Tage':'aktueller Ausschnitt')+'</h3><small>Berliner Zeit · Ausschnitt aus dem Feed</small>'+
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
   Eigene Creator nur mit bestätigter Raum-ID, Scouting nur mit separater Videoquelle. */
const fmt=n=>n==null?'–':Number(n).toLocaleString('de-DE');
const esc=x=>String(x??'').replace(/[<>"'&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[k]));
const ic=(k,s=19)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgIcons[k]||''}</svg>`;
const icon=(a,k,title,cls='',size=19,pressed)=>`<button data-a="${a}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}"${pressed===undefined?'':' aria-pressed="'+pressed+'"'}>${ic(k,size)}</button>`;
const btn=(a,html,cls='')=>`<button data-a="${a}" class="${cls}">${html}</button>`;
const tag=(name,n)=>`<span>${name}</span><b class="num">${fmt(n)}</b>`;
const time=n=>n==null?'–':n<60?n+' min':Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'m';
const stone=()=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24"><path fill="#50D8FF" d="M1 9 6 3H18L23 9 12 22Z"/><path fill="#A4F5FF" d="M1 9H23L18 3H6Z"/><path fill="#459BF6" d="M1 9H7L12 22ZM23 9H17L12 22Z"/><path fill="#FBFFFF" d="M7 9 12 3 17 9Z"/></svg>';
/* Hotfix 7.1.6 (C1): keine Masterliste in der App. Die Ansicht bleibt nur als Ziel-Umleitung auf LIVE-Scouting. */
const NO_MASTER=v=>v==='master'?'live':v;
const modes={live:'LIVE-Scouting',master:'Masterliste',mine:'Meine Auswahl',off:'Deaktiviert',hidden:'Für mich ausgeblendet'/* ZOE-1.1 U4 */,own:'Meine Creator',today:'Dashboard',push:'Push-Planung'};
function mount(el,api,opts={}){
 if(!api?.query||!api.decide)throw Error('ZOE adapter required');
 const root=el.shadowRoot||el.attachShadow({mode:'open'});
 root.innerHTML=`<style>${styles}</style><div class="shell"><aside></aside><div class="main"><header></header><div id="notice" role="note"></div><div id="stale" role="status"></div><div id="take-status" role="status" hidden></div><section id="body"></section></div><nav></nav><dialog aria-labelledby="zoe-dialog-title"></dialog><div class="toast" role="status" hidden></div></div>`;
 const $=s=>root.querySelector(s), on=(x,v)=>x===v?'on':'';
 const shell=$('.shell'),dialog=$('dialog');
 if(api.demo&&opts.portraits)shell.style.setProperty('--sheet','url("'+new URL(opts.portraits,document.baseURI).href+'")');
 let removeTiles=()=>{},disposed=false;
 /* Hotfix 7.1.5: "Bestaetigen" bei aelterer Pruefung. Nach Nesips Druck fordert der Server eine
    frische Pruefung an; die Oberflaeche wiederholt GENAU diesen Druck alle 30 s (hoechstens 25 Min.,
    nur solange die App offen ist) und bestaetigt, sobald die Pruefung frisch ist. Exklusivitaet und
    alle Regeln prueft weiter der Server (live_decide). Ein zweiter Druck oder Ablehnen bricht ab. */
 const AUTO_GAP_MS_U715=30000,AUTO_MAX_MS_U715=25*60000;let autoTake=null,autoGen=0;
 /* Codex-P2: autoGen macht auch einen noch ausstehenden Start ungueltig (Abbruch waehrend des ersten Aufrufs) */
 function stopAuto(){autoGen++;if(autoTake){clearTimeout(autoTake.timer);autoTake.cancelRead?.();autoTake.cancelDecision?.();autoTake=null;$('#take-status').hidden=true}}
 let view=Object.hasOwn(modes,opts.start)?NO_MASTER(opts.start):'live',market=opts.market==='FR'?'FR':'DE',order='diamonds',only=false,offset=0,search='',layout='grid',result,token=0,undo,notice,throttle,month=false,pending=false,slotMap={},cleanVideo,lastOk=0,stale=false,bgFailed=false,support='all';/* ZOE-Patch P6, S1 */
 // Nr. 59: Der Anzeigestandard ist keine bestaetigte Wahl fuer die Akademie.
 let chosenMarket=null;
 if(!api.demo){
   try{
     const regions=document.cookie.split(';').map(c=>c.trim()).filter(c=>c.startsWith('zoe_admin_region='));
     const saved=regions.length===1&&/^zoe_admin_region=(DE|FR)$/.exec(regions[0])?.[1];
     if(saved)market=chosenMarket=saved;
   }catch{}
 }
 // Only view names in the fragment. No IDs, search terms or personal links.
 const entryView=view,navURL=!api.demo&&/^\/portal\/admin\/zoe(?:\/|$)/.test(window.location?.pathname||'')&&!!window.history?.pushState;
 function routeView(){
   const key=/^#zoe-([a-z]+)$/.exec(window.location.hash)?.[1];
   return key&&key!=='push'&&Object.hasOwn(modes,key)?NO_MASTER(key):entryView;
 }
 function address(write){
   if(!navURL)return;
   document.title='ZOE★ · '+modes[view]+' · '+market;
   const goal=view===entryView?'':'#zoe-'+view;
   if(write&&goal!==window.location.hash)window.history.pushState(null,'',window.location.pathname+window.location.search+goal);
 }
 if(navURL)view=routeView();
 // L3: Nur den Rückweg dieses Tabs merken, keine Profile, Suchbegriffe oder Treffer.
 const returnKey='zoe:watchlist-return',listSelector='a[href="/portal/admin/scouting#supporter-watchlist"]';
 let hintsFromCard=false;
 function rememberListOrigin(e){
   if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
   const link=e.target.closest(listSelector);
   if(!link||link.target&&link.target!=='_self')return;
   const from=dialog.open?(dialog.className==='u7-supporter'?(hintsFromCard?'row':'alerts'):'watch'):'card';
   try{window.sessionStorage.setItem(returnKey,JSON.stringify({from,market,view,at:Date.now(),
     y:Math.round(window.scrollY),top:Math.round(dialog.scrollTop)}))}catch{}
 }
 function takeListOrigin(){
   try{
     const raw=window.sessionStorage.getItem(returnKey);
     if(!raw)return;
     window.sessionStorage.removeItem(returnKey);
     const m=JSON.parse(raw),age=Date.now()-m.at;
     if(m.market!==market||!['alerts','row','watch','card'].includes(m.from)||!Number.isSafeInteger(age)||age<0||age>1800000||
        !Number.isSafeInteger(m.y)||!Number.isSafeInteger(m.top))return;
     const back=window.performance?.getEntriesByType?.('navigation')[0]?.type==='back_forward';
     const ref=document.referrer&&new URL(document.referrer);
     const dashboard=view==='today'&&ref?.origin===window.location.origin&&ref.pathname==='/portal/admin/scouting';
     if(dashboard||back&&m.view===view)return m;
   }catch{}
 }
 let origin=navURL?takeListOrigin():null;
 function restoreListOrigin(){
   if(!origin)return;
   const m=origin;
   origin=null;
   if(disposed||dialog.open||m.market!==market)return;
   const card=$('#body '+listSelector);
   const target=m.from==='row'?$('#body [data-a="alerts"]'):m.from==='alerts'?$('header [data-a="alerts"]'):
     m.from==='watch'&&view===m.view?$('[data-a="watch"]'):card;
   if(!target)return;
   if(m.view===view)window.scrollTo(0,m.y);
   target.focus({preventScroll:true});
   if(target===card){target.scrollIntoView({block:'center'});return}
   target.click();
   if(dialog.open){
     dialog.scrollTop=m.top;
     dialog.querySelector(listSelector)?.focus();
   }
 }
 /* ZOE-1.1 U1/U2: Land und Modus sofort setzen, noch bevor Inhalte gezeichnet werden */
 const brandCtl=bindBrand(shell,market);
 /* ZOE-1.1 U5: nur Pfade der eigenen Herkunft */
 const links=Array.isArray(opts.links)?opts.links.filter(l=>l&&typeof l.href==='string'&&/^\/(?!\/)[A-Za-z0-9._\/?=&-]*$/.test(l.href)&&typeof l.label==='string').slice(0,10):[];
 const linkLine=l=>`<a class="line" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',21)}<div><strong>${esc(l.label)}</strong><small>${esc(l.sub||'')}</small></div>${ic('ChevronRight',18)}</a>`;
 const staleAfter=Number.isFinite(api.staleAfterMs)&&api.staleAfterMs>0?api.staleAfterMs:180000;
 /* Komplettcheck 97 S7: alle Uhrzeiten in Berliner Zeit (nicht Gerätezeit). Liegt der Zeitpunkt nicht am heutigen
    Berliner Tag, steht das Datum davor ("25.12. 22:12"), damit ein Stand von gestern nicht wie heute aussieht. */
 const berlinTag=t=>new Date(t).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'});
 const hhmm=t=>{const d=new Date(t);if(!Number.isFinite(d.getTime()))return '–';const hm=d.toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});return berlinTag(d)===berlinTag(Date.now())?hm:d.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'})+' '+hm};
 const limit=24;
 const photo=p=>p.photo!=null&&api.demo?`<span class="portrait" style="--x:${p.photo%4*100/3}%;--y:${Math.floor(p.photo/4)*50}%"></span>`:p.avatar&&/^https:\/\//.test(p.avatar)?`<img class="portrait" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">`:`<span class="portrait placeholder">${esc(p.handle.slice(0,2).toUpperCase())}</span>`;
 const avatar=p=>`<span class="avatar">${photo(p)}</span>`;
 const label=p=>p.status==='off'?'Deaktiviert':p.status==='mine'?'Mir zugeordnet':p.status==='taken'?'Reserviert':p.eligible==='free'&&nurZuletztFrei(p)?'Zuletzt frei':positivOhneFreigabe(p)?'Positiv geprüft · kein Frei-Kandidat'/* ANZEIGE-0632 */:({own:'Agentur',bound:'Nicht einladbar',free:'Frei',unknown:'Prüfung offen'})[p.eligible]||'Prüfung offen';
 const cls=p=>p.eligible==='free'&&p.status==='active'?'green':'';
 /* ZOE-1.1 U1 (ersetzt ZOE-Patch P2 und den generierten Stern): eine Markenstelle, nur Originalbild je Land */
 const brand=()=>agencyHome(market);
 let liveOnly=view==='own'&&!api.demo;
 const pushVisible=()=>api.demo||market==='DE';
 function ownStatus(){
   const count=result.counts.own;
   if(stale||bgFailed||result.teamOK===false||count==null)return 'LIVE-Stand unklar';
   if(view==='own'&&(search||support!=='all'))return fmt(result.total)+' Treffer';
   if(count===0)return 'Gerade niemand live';
   if(!search&&(view==='today'||liveOnly)&&count!==result.total)
     return fmt(result.total)+' von '+fmt(count)+' LIVE-Profilen verfügbar';
   return fmt(count)+' gerade live';
 }
 function toast(msg,allow=false){if(disposed)return;clearTimeout(notice);let t=$('.toast');t.hidden=false;t.innerHTML=esc(msg)+(allow?btn('undo','Rückgängig'):'');notice=setTimeout(()=>t.hidden=true,5200)}
 // Eine Listenposition ist keine Identitaet. Nach einem Austausch nur dieselbe
 // Aktion desselben Profils im selben Bereich wieder fokussieren.
 function rememberFocus(){
   const el=root.activeElement;
   if(!el)return;
   const area=el.closest('dialog,header,aside,nav,#body,#notice,#take-status');
   if(!area)return;
   // Gleichlautende Zusammenfassungen können zu verschiedenen Supportern gehören.
   const markings=el.closest('[data-markings]');
   if(markings)return ()=>{
     if(!el.isConnected&&markings.isConnected&&dialog.open)markings.focus({preventScroll:true});
   };
   // Der Name der Supporter-Taste im Kopf meldet wechselnde Treffer. Die Aktion bleibt dieselbe.
   const signature=n=>JSON.stringify([n.tagName,n.dataset.a,n.dataset.k,n.closest('[data-id]')?.dataset.id,
     n.getAttribute('href'),area.tagName==='HEADER'&&n.dataset.a==='alerts'?null:n.getAttribute('aria-label'),
     n.hasAttribute('data-appearance')]);
   const key=signature(el),where=area.tagName==='DIALOG',wasMarket=market,wasView=view;
   return ()=>{
     if(disposed||el.isConnected||market!==wasMarket||view!==wasView||where!==dialog.open)return;
     const target=[...area.querySelectorAll('button:not(:disabled),a[href],summary,input,select,textarea')].find(n=>signature(n)===key);
     const fallback=where?dialog.querySelector('[data-a="close"]'):$('#find')||$('#body h1');
     if(!target&&fallback?.tagName==='H1')fallback.tabIndex=-1;
     (target||fallback)?.focus({preventScroll:true});
   }
 }
 let returnFocus;
 let backstageMarkup='';
 function close(){backstageMarkup='';if(dialog.className==='u7-leads')stopLeadRead();if(dialog.open){dialog.close();returnFocus?.();returnFocus=null}cleanVideo?.();cleanVideo=null;dialog.innerHTML=''}
 function show(html,cl=''){
 close();returnFocus=rememberFocus();dialog.className=cl;dialog.innerHTML=html;dialog.showModal();dialog.scrollTop=0;
 }
 const bar=t=>`<div class="modalbar"><h2 id="zoe-dialog-title">${t}</h2>${icon('close','X','Schließen','square')}</div>`;
 /* Hotfix 7.1.5 (A8): Kopf-Glocke = Backstage-Benachrichtigungen, rot mit Anzahl ungelesen (letzter
    bekannter Stand je Markt aus dem Dashboard). Das Supporter-Symbol bleibt erreichbar. Nur bestätigte aktuelle Hinweise erhalten einen Punkt. */
 const unreadSeen={};
 const liveUnavailable=()=>stale||bgFailed||result?.feedOK===false||result?.sourceOK===false;
 /* Paket 101 I2: "Stand veraltet" hat mehrere Ursachen, jede wird getrennt benannt (nichts ausgeblendet) */
 const staleCauses=()=>{const c=[];
  /* Codex p101: Feed-Zustand vom Server zuerst; feedOK false bei Feed ok heißt: persönlicher Filter fehlt */
  const fs=result?.feedState;
  if(fs==='stale')c.push('Scout-Feed älter als 11 Min.');
  else if(fs&&fs!=='ok')c.push('Scout-Feed nicht verfügbar');
  else if(fs==='ok'&&result.feedOK===false)c.push('Persönlicher Filter nicht verfügbar');
  else if(result&&result.feedOK===false)c.push('Scout-Feed nicht bestätigt');
  if(result&&result.feedOK!==false&&result.sourceOK===false)c.push('Quelle nicht bestätigt');
  /* Codex p101: Schwelle, nicht verstrichene Zeit; lastOk zählt nur erfolgreiche Abrufe */
  if(stale)c.push('Browser seit über '+Math.round(staleAfter/60000)+' Min. ohne erfolgreichen Abruf');
  if(bgFailed)c.push('Aktualisierung fehlgeschlagen');
  return c};
 function bellButton(c){
   const X=result?.heute?.extras,n=X?.state==='ok'?X.data?.notices:null;
   if(n&&Number.isFinite(n.unread))unreadSeen[market]=n.unread;
   const u=unreadSeen[market];
   const older=u&&(!Number.isFinite(n?.unread)||X?.data?.stale||bgFailed);
   const title=(older?'Letzter bekannter Stand · ':'')+'Benachrichtigungen von Backstage';
   const bell=`<button data-a="bell" class="bell u7-bell" title="${title}" aria-label="${u?esc((older?'Letzter bekannter Stand · ':'')+fmt(u)+' ungelesene Benachrichtigungen von Backstage'):title}">${ic('Bell',21)}${u?`<b class="u7-bellnum">${fmt(u)}</b>`:''}</button>`;
   // watch zählt markierte Profile. Nur alerts enthält die bestätigten Hinweise der Glocke.
   const hasHints=api.demo?c.watch:!liveUnavailable()&&Array.isArray(result?.alerts)&&result.alerts.length>0;
   /* Paket 101 L2: neue Hinweise nicht nur als roter Punkt, sondern auch im zugänglichen Namen */
   const label=!api.demo&&(!result||liveUnavailable())?'Supporter-Hinweise · LIVE-Stand unklar':hasHints?'Supporter-Hinweise · neue Treffer':'Supporter-Hinweise';
   return (!api.demo||hasHints?icon('alerts','HeartHandshake',label,hasHints?'bell dot':'bell',21):'')+bell;
 }
 function header(){
 // Aufschub: die Marktwahl (aria-pressed) aber sofort richtig setzen, der Aktualisieren-Knopf liest den Markt daraus.
 if(slotHeld){headerDue=true;root.querySelectorAll('header [data-a^="market-"]').forEach(b=>{const on=b.dataset.a==='market-'+market;b.setAttribute('aria-pressed',String(on));b.classList.toggle('on',on)});return}
 address(false);
 /* ZOE-1.5 M1: Kopf und Menü auch ohne Daten (vor dem ersten Abruf, bei Ausfall) */
 const c=result?.counts||{};
 const nav=(v,k,t,n)=>btn('go-'+v,ic(k,20)+t+(n?'<b class="num">'+fmt(n)+'</b>':''),'navitem '+on(view,v));
 /* ZOE-1.1 U1/U5: Seitenleiste mit Originalmarke, Rückwege statt zweiter Leiste */
 $('aside').innerHTML=brand()+`<div class="navset">${nav('today','LayoutDashboard','Dashboard')}${nav('own','UsersRound','Meine Creator')}${(pushVisible()?nav('push','CalendarClock','Push-Planung'):'')}</div><small>RECRUITING</small><div class="navset">${nav('live','Radar','LIVE-Scouting',liveUnavailable()?null:c.live)}${nav('mine','Bookmark','Meine Auswahl',c.mine)}${nav('off','UserRoundMinus','Deaktiviert',c.off)}${nav('hidden','Eye','Ausgeblendet',c.hidden)}${btn('more',ic('Menu',20)+'Menü','navitem')}</div>${links.length?'<small>WEITERE</small><div class="navset">'+links.map(l=>`<a class="navitem" href="${esc(l.href)}">${ic(l.icon||'ChevronLeft',20)}${esc(l.label)}</a>`).join('')+'</div>':''}<div class="account"><strong>Administration</strong></div>`;
 /* ZOE-1.1: EINE kompakte Kopfzeile (Marke, Land, Glocke). Die Marke steht mobil hier, am Desktop in der Seitenleiste. */
 const refreshHost=$('header [data-refresh-slot]')||document.createElement('span');
 refreshHost.dataset.refreshSlot='';
 /* FEHLERABSCHLUSS-0559: WebKit (iPhone) wertet ":has(...) + .reload" nach dem Einhängen des zentralen Knopfs
    nicht neu aus, dann stehen zwei Knöpfe im Kopf. Ein Beobachter markiert den Platzhalter, solange der zentrale
    Knopf wirklich darin steckt; ohne ihn (vor der Montage, nach dem Entfernen) bleibt der lokale Knopf sichtbar. */
 if(!slotObs&&typeof MutationObserver==='function'){const sync=()=>refreshHost.toggleAttribute('data-refresh-docked',[...refreshHost.children].some(e=>e.hasAttribute('data-zoe-refresh')));slotObs=new MutationObserver(sync);slotObs.observe(refreshHost,{childList:true});sync();}
 $('header').innerHTML=`${icon('more','Menu','Menü öffnen','menu-open',22)}${brand()}<div class="crumb">${['today','own','push'].includes(view)?'Agentur':'Recruiting'} ${ic('ChevronRight',15)} <strong>${modes[view]}</strong></div><div class="right">${api.demo?btn('help','Demo','demo'):''}${marketSwitch(market)/* ZOE-1.5: Flaggen statt DE/FR-Text */}${appearanceButton()}${icon('reload','RefreshCw','Jetzt aktualisieren','reload'+(busy?' busy':''),21)/* 2212: Aktualisieren neben Hell/Dunkel */}${bellButton(c)}</div>`;
 $('header .appearance').after(refreshHost);
 window.dispatchEvent(new Event('zoe:refresh-slot'));
 brandCtl.update(market);
 const bell=$('header .u7-bell');
 if(bell)bell.disabled=!result;
 $('nav').innerHTML=[['today','LayoutDashboard','Dashboard'],['own','UsersRound','Creator'],['live','Radar','Scouting'],['mine','Bookmark','Auswahl'],['more','Menu','Mehr']].map(([v,k,t])=>btn(v==='more'?'more':'go-'+v,ic(k,22)+t,on(view,v)||v==='more'&&['push','master','off','hidden'].includes(view)?'on':'')).join('');
 /* Komplettcheck 97 S6: aktiver Menüpunkt für Vorleseprogramme (Seitenleiste und untere Leiste).
    "Mehr" ist aktiv, wenn die aktuelle Seite dort liegt: aria-current="true" statt "page". */
 if(root.querySelectorAll)root.querySelectorAll('aside .navitem, nav button').forEach(b=>{if(b.classList&&b.classList.contains('on'))b.setAttribute('aria-current',b.dataset&&b.dataset.a==='more'?'true':'page');else if(b.removeAttribute)b.removeAttribute('aria-current')});
 }
 /* ANZEIGE-0632: Server setzt bestaetigung, wenn der aktuelle Raum nicht in der Masterliste steht */
 function nichtBestaetigbar(p){return p?.bestaetigung==='nicht_freigeschaltet'}
 /* Codex P2-3: vor jedem state "mine" (auch Rueckgaengig) zusaetzlich der aktuell geladene Profilzustand */
 function mineGesperrt(p){const cur=result?.items?.find(i=>i.id===p?.id&&i.market===p?.market);return nichtBestaetigbar(p)||nichtBestaetigbar(cur)}
 function positivOhneFreigabe(p){return p.eligible==='unknown'&&p.pruefung?.status==='positiv'}
 function profilHinweis(p){
 if(p.status==='mine')return 'Gib das Profil zuerst frei, bevor du es persönlich ausblendest.';
 if(p.hidden){
   const rest=p.status==='off'?' Das Profil bleibt global deaktiviert.':p.status==='taken'?' Es bleibt für jemand anderen reserviert.':'';
   return '„Wieder einblenden“ hebt deine persönliche Ausblendung auf.'+rest;
 }
 if(p.status==='off')return 'Globaler Ausschluss. Nur manuelles Aktivieren hebt ihn auf.';
 if(p.status==='taken')return 'Von jemand anderem reserviert.';
 if(nichtBestaetigbar(p))return '„Ablehnen“ gilt nur für dich. Für Profile außerhalb der Masterliste ist die Bestätigung noch nicht freigeschaltet.';
 return bestaetigungsHinweis(p)||'„Ablehnen“ gilt nur für dich, alle anderen sehen das Profil weiter. „Bestätigen“ reserviert es für dich allein.';
 }
 function bestaetigungsHinweis(p){
 if(p.hidden||p.status!=='active'||p.own||nichtBestaetigbar(p))return '';
 const now=Date.now();
 if(p.live!==true)return 'Kein aktueller LIVE-Status. Eine Reservierung ist gerade nicht möglich.';
 if(liveUnclear(p))return 'LIVE-Quelle für diesen Markt unklar. Beim Bestätigen prüft der Server den aktuellen Stand. Ohne aktuellen Feed ist keine Reservierung möglich.';
 if(Number.isFinite(p.seenAt)&&(now-p.seenAt>15*60000||p.seenAt>now))return 'LIVE-Sichtung nicht mehr aktuell. Bitte lade die Liste neu.';
 if(positivOhneFreigabe(p))return 'Die Prüfung war positiv. Das Profil ist derzeit nicht zur Reservierung verfügbar.';
 if(p.eligible!=='free')return p.eligible==='bound'?'Laut letzter Prüfung nicht einladbar.':'Eine gültige positive Prüfung für diesen Raum fehlt.';
 if(Number.isFinite(p.checkedAt)&&(now-p.checkedAt>25*60000||p.checkedAt>now))return 'Die Prüfung ist nicht mehr aktuell. Bitte lade die Liste neu.';
 if(filterFehlt())return 'Persönlicher Filter nicht verfügbar. Beim Bestätigen prüft der Server die Reservierung.';
 return '';
 }
 function decisions(p,wide=false){
 if(p.own||!p.id)return '';
 const off=p.status==='off',mine=p.status==='mine',id=esc(p.id);
 /* ZOE-1.1 U4: persönlich ausgeblendet → nur persönlich wieder einblenden */
 if(mine)return btn('active',ic('RotateCcw',16)+'Freigeben','restore');
 if(p.hidden)return btn('active',ic('RotateCcw',16)+'Wieder einblenden','restore');
 /* ZOE-1.1 U4 (Codex P1): globaler Ausschluss nur mit ausdrücklicher Bestätigung aufheben */
 if(off)return btn('confirm-active',ic('RotateCcw',16)+'Global aktivieren …','restore');
 /* ZOE-1.1 U4: von jemand anderem reserviert → keine Aktion, nur Hinweis */
 if(p.status==='taken')return '<div class="blocked">Reserviert</div>';
 /* ZOE-1.1 U4: Rot blendet nur für mich aus (keine globale Deaktivierung) */
 return `<div class="decisions ${wide?'wide':''}" data-id="${id}">${/* R2: bei eigener Reservierung kein Ausblenden, nur Zurück */mine?'':`<button data-a="off" class="no" aria-label="@${esc(p.handle)} für mich ausblenden" title="Ablehnen (nur für mich)">${ic('X',21)}<span>Ablehnen</span></button>`}${wide?'':icon('profile','Info','Profil von @'+p.handle,'info',19)}${/* ANZEIGE-0632: "neu" ausserhalb der Masterliste ist geprueft frei, aber nicht bestaetigbar: Hinweis statt Knopf */!mine&&nichtBestaetigbar(p)?'<div class="blocked nf">Bestätigung noch nicht freigeschaltet</div>':mine||p.eligible==='free'?`<button data-a="${mine?'active':'mine'}" class="yes" title="${mine?'Freigeben':'Mir zuordnen'}" aria-label="@${esc(p.handle)} ${mine?'freigeben':'mir zuordnen'}">${ic(mine?'RotateCcw':'Check',21)}<span>${mine?'Zurück':'Bestätigen'}</span></button>`:wide?(positivOhneFreigabe(p)?'<div class="blocked">Keine Reservierung möglich</div>':'<div class="blocked">Zusage erst nach Prüfung</div>'):''/* 22.12.: Status steht auf der Karte */}</div>`;
 }
 const watch=p=>p.watch?`<span class="watch">${ic('Star',14)} ${esc(p.watch)}</span>`:'';
 // Eigene Profile hängen von der Teamquelle ab, nicht vom Scouting-Feed.
 // feedOK schließt den persönlichen Filter ein. feedState beschreibt nur den Markt.
 const filterFehlt=()=>result?.feedState==='ok'&&result.feedOK===false;
 const liveUnclear=p=>stale||bgFailed||(p.own?result?.teamOK===false:
   result?.sourceOK===false||(result?.feedState!=null?result.feedState!=='ok':result?.feedOK===false));
 const nurZuletztFrei=p=>p.live!==true||liveUnclear(p);
 function liveURL(p){
   if(api.demo||liveUnclear(p)||(!p.own&&filterFehlt()))return '';
   /* ZOE 1.7 + 1.6 zusammengefuehrt (Agent 04): EIN Linkweg. Quelle = serverseitig gebauter
      p.liveUrl (tiktokLiveUrl), hier nur die Sperrregeln aus 1.7 und der Abgleich mit dem Handle. */
   return directLiveURL(p,market);
 }
 function testURL(p){return opts.roomTest===true?roomTestURL(p,liveURL(p)):''}
 function tile(p){
 return `<article data-id="${esc(p.id)}"><button class="cover" data-a="profile" aria-label="Details @${esc(p.handle)}">${photo(p)}<span class="preview"></span><div class="shade"></div>${api.demo?'':'<span class="missing">Kein Videobild</span>'}<div class="badges"><span class="live">${liveUnclear(p)?'unklar':'<i></i>LIVE'}</span><span class="viewer" title="${esc(standText(p,'eyes'))}">${ic('Eye',15)}${fmt(p.eyes)}</span></div><div class="cardtext">${watch(p)}<strong>@${esc(p.handle)}</strong><div class="facts" title="${esc(diaTitle(p))}">${stone()}${diaVal(p,true)}<em></em>${ic('Clock3',15)}${time(p.minutes)}</div>${diaMark(p)/* Folgeauftrag P1: Kennzeichnung als eigene Zeile, .facts bleibt so breit wie vorher */}</div></button>${decisions(p)}${/* ZOE 1.6: neuer Tab, Scroll und Filter bleiben hier erhalten; Einbetten blockiert */liveURL(p)?`<a class="ttlink" href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer">LIVE auf TikTok öffnen ${ic('ExternalLink',14)}</a>`:''}</article>`;
 }
 function row(p,compact=false){
 const unclear=liveUnclear(p);
 return `<div class="row" data-id="${esc(p.id)}"><button class="person" data-a="profile">${avatar(p)}<div><strong>@${esc(p.handle)}</strong><small class="${cls(p)}">${/* Hotfix 7.1.5: eigene Creator ohne "Agentur · –"; Startzeit nur, wenn belegt */p.own&&p.live?(unclear?'LIVE unklar':'<i class="red"></i>LIVE')+(!unclear&&(Number.isFinite(p.seitCa)||Number.isFinite(p.minutes))?(Number.isFinite(p.seitCa)?' · seit ca. '/* 7.1.9: Messzeit minus gemessene Backstage-Dauer */:' · seit ')+esc(new Date(Number.isFinite(p.seitCa)?p.seitCa:Date.now()-p.minutes*60000).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})):''):`${p.live?(unclear?'LIVE unklar · ':'<i class="red"></i>LIVE · '):''}${label(p)}${p.live&&!unclear&&Number.isFinite(p.minutes)?' · '+time(p.minutes):''}`}</small></div></button>${p.live?`<span class="stat${diaMark(p)?' marked':''}" title="${esc(diaTitle(p))}">${stone()}${diaVal(p,true)}${diaMark(p)/* Folgeauftrag P1: unter dem Wert, .stat waechst nicht */}</span>`:''}${!compact&&!p.own?decisions(p):icon('profile','ChevronRight','Profil')}</div>`
 }
 function head(extra=''){
 return `<div class="heading"><h1>${modes[view]}</h1>${extra}</div>`;
 }
 function tools(){
 const c=result.counts;
 return `<div class="tools"><label class="search">${ic('Search')}<input id="find" type="search" autocomplete="off" placeholder="Creator suchen" aria-label="Creator suchen" value="${esc(search)}"></label>${['live','master','own'].includes(view)?btn('watch',watchInner(),'filter '+(only||support!=='all'?'chosen':'')):''}<div class="grow"></div><label class="sort">${ic('ArrowDownWideNarrow',18)}<select aria-label="Sortieren (Zahlen absteigend, Name aufsteigend)">${Object.entries({diamonds:'Diamanten ↓ meiste zuerst',eyes:'Zuschauer ↓ meiste zuerst',minutes:'Dauer ↓ längste zuerst',name:'Name A–Z'}).map(([v,k])=>`<option value="${v}" ${order===v?'selected':''}>${k}</option>`).join('')}</select>${ic('ChevronDown',15)}</label>${view==='own'?'<div class="switch">'+icon('grid','LayoutGrid','Kacheln',on(layout,'grid'),19,layout==='grid')+icon('list','List','Listenansicht',on(layout,'list'),19,layout==='list')+'</div>':''}</div>`;
 }
 const watchInner=()=>ic('Star',17)+(support==='gift'?'Geschenke':support==='visit'?'Besuche':'Supporter')+(view==='live'&&support==='all'&&!liveUnavailable()&&result.counts.watch?'<b>'+fmt(result.counts.watch)+'</b>':'');
 /* ZOE-Patch P5: Kopfbereich getrennt von Suchfeld/Werkzeugen, damit der stille Refresh ihn erneuern kann */
 function page(){return `<div id="top">${top()}</div>`+tools()+`<div id="results"></div>`}
 function top(){
 const c=result.counts,live=view==='live',master=view==='master';
 let extras=live?(stale||bgFailed||((result.feedOK===false||result.sourceOK===false)&&c.live!=null)?'<span class="pill">Stand veraltet</span>':(c.live==null?`<span class="pill" title="${esc(result.liveReason||'')}">Stand unklar${result.liveReason?' · '+esc(result.liveReason):''}</span>`/* B3: keine 0 ohne aktuelle Quelle */:`<span class="pill"><i class="red"></i>${fmt(c.live)} live</span>`))/* ZOE-Patch P1/P6 */:master&&api.demo?btn('reimport',ic('RefreshCw',15)+'Import testen','filter'):'';
 return head(extras)+`<div class="sub">${/* ZOE-1.1: c.master ist KEINE Masterlisten-Groesse, sondern Masterprofile, die im 6-h-Fenster in Raeumen gesichtet wurden ("52") */''}${live?'Nur geprüft freie LIVEs'+(!liveUnavailable()&&Number.isSafeInteger(c.pruefung)&&c.pruefung>0?' · '+fmt(c.pruefung)+' für dich noch ungeprüft'/* Hotfix 7.1.6 (P1-1): keine Abholung belegt, deshalb nicht "in Prüfung" */:'')+' · Ablehnen gilt dauerhaft nur für dich':master?masterSub():view==='mine'?'Nur deine Reservierungen':view==='off'?'Globale Ausschlüsse (alter roter Knopf), bleiben bis zum bestätigten Aktivieren.':view==='hidden'?'Nur für dich ausgeblendet. Alle anderen sehen diese Profile weiter.':ownStatus()}${/* TEAMCHECK B5/R1: Uhrzeit mit Quelle benennen */live?' · Scout-Feed '+(/\d\d:\d\d/.test(String(result.summary.asOf??''))?'Stand\u00a0'+esc(result.summary.asOf):result.summary.asOf?esc(result.summary.asOf):'Stand unbekannt'):view==='own'&&result.teamOK!==false?' · Team-Liste Stand\u00a0'+esc(result.teamAsOf||'unbekannt'):''}</div>`+
 (view==='own'&&!api.demo?'<div class="tabs">'+btn('own-now','Jetzt LIVE',liveOnly?'on':'')+btn('own-all','Alle Creator',liveOnly?'':'on')+'</div>':'')+
 (master||view==='off'||view==='hidden'?`<div class="tabs">${btn('go-hidden',tag('Ausgeblendet',c.hidden),on(view,'hidden'))}${btn('go-off',tag('Global aus',c.off),on(view,'off'))}</div>`:'');
 }
 // Scout 22.12. (Vorgabe Nesip): kein Videospieler fuer fremde LIVEs mehr (Medien-Schnittstelle entfernt).
 // 0078: belegte Profildaten aus der Masterliste (Haupt-PC). Nur vorhandene Werte, mit Quelle und Stand.
 // Diamanten im Monat gibt es fuer fremde Creator in keiner Quelle und werden nicht angezeigt.
 // Update 7: Pruefung und Herkunft im Detail (nur belegte Werte)
 function pruefPanel(p){
   const positiv=positivOhneFreigabe(p),zeit=positiv?p.pruefung.at:p.checkedAt;
   const at=Number.isFinite(zeit)?new Date(zeit).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   const seen=Number.isFinite(p.seenAt)?new Date(p.seenAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   const rows=[['Status',p.eligible==='free'?(nurZuletztFrei(p)?'zuletzt geprüft frei':'geprüft frei'):p.eligible==='bound'?'nicht einladbar':positiv?pruefStatus(p)[1]:'Prüfung offen'],['Geprüft um',at],
     ['Einladungsart (Prüfung)',p.invitation==='premium'?'Premium':p.invitation==='regular'?'Regulär':'nicht gemeldet'],['Quelle',p.quelle==='master'?'Masterliste':p.quelle==='neu'?'neu aus dem Feed':p.quelle==='backstage'?'Backstage-Vorschlag':'nicht belegt'],
     ['Zuletzt gesichtet',seen],['LIVE',liveSeit(p)]];
   const b=p.beobachtet,bSeit=b&&Number.isFinite(b.seit)?new Date(b.seit).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'}):'';
   /* FEHLERABSCHLUSS-0559 (Prüfer B P3): das Datum ist der früheste gespeicherte Raum (live_rooms), keine lückenlose Beobachtung */rows.push(['Erfasste LIVEs'+(bSeit?' ab '+bSeit:''),b?fmt(b.lives)+' LIVEs · Ø '+(b.avgZuschauer==null?'–':fmt(b.avgZuschauer))+' Zuschauer (Stichprobe)':'nicht belegt'],
     ['Follower (Masterliste)',p.masterProfile?fmt(p.masterProfile.follower):'nicht belegt'],['Diamanten 30 Tage','nicht belegt']);
   return '<h3>Prüfung</h3><div class="stats">'+rows.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(String(v))}</strong></div>`).join('')+'</div>'+
     '<small>* in der Liste: Einladungsart aus dem Backstage-Abgleich je Creator, nicht aus der Prüfung dieses LIVE.</small>';
 }
 function masterProfilePanel(m){
   const d=t=>Number.isFinite(t)?new Date(t).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'}):'–';
   const stand=Number.isFinite(m.stand)?new Date(m.stand).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'–';
   const rows=[['Follower',fmt(m.follower)],['Sichtungen',fmt(m.seenCount)],['Zuerst gesehen',d(m.firstSeen)],['Zuletzt gesehen',d(m.lastSeen)],
     ['Ranking',m.ranking==null?'–':'#'+fmt(m.ranking)],['Einladungsart (Backstage, je Creator)',m.creatorType==='Premium'?'Premium':m.creatorType==='Regular'?'Regulär':'–']];
   return '<h3>Aus der Masterliste</h3><div class="stats">'+rows.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(String(v))}</strong></div>`).join('')+'</div>'+
     `<small>Quelle: ${m.quelle==='france_scout'?'France Scout':'Master Scout'} (Haupt-PC), Stand ${esc(stand)}. Diamanten im Monat: nicht belegt. Die Einladungsart hier ist kein Prüfergebnis für diesen LIVE.</small>`;
 }
 function masterSub(){
   const a=result.masterActive,t=a&&Number.isSafeInteger(a.total)?fmt(a.total):'unbekannt';
   const st=a&&Number.isSafeInteger(a.at)?' · Stand '+new Date(a.at).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
   return 'Aktiver Bestand (Haupt-PC): '+t+st+' · Hier nur der 6-h-Ausschnitt: '+fmt(result.counts.master)+' Kandidaten (Sichtungen und Entscheidungen). Suche, Sortierung und Seiten gelten nur für diesen Ausschnitt.';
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
 if(profile&&profile.own)players.set(target,api.attachTile?.(target,profile));   /* 22.12.: kein Scout-Video */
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
 // Kein falscher Negativbefund. Belegte Ereignisse bleiben lesbar.
 if(support==='all'||result.supportState!=='inactive'||stale||bgFailed||
    (view==='live'&&(result.feedOK===false||result.sourceOK===false))||
    (view==='own'&&liveOnly&&(result.teamOK===false||result.ownList?.state==='unclear')))return listingRows();
 const kind=support==='gift'?'Geschenke':'Besuche';
 const why=supWhy(result.supportRoomWs);
 const info='<div class="ownlist warn" role="status"><strong>'+kind+' · Erfassung '+esc(why.k)+'</strong>'+
    '<small>'+esc(why.t)+' '+(result.total?'Nur bereits erfasste Ereignisse sind sichtbar.':'Aktuelle '+kind+' lassen sich nicht prüfen.')+'</small>'+
    btn('clear','Filter löschen','link')+(!api.demo&&view==='live'?watchlistLink:'')+'</div>';
 return info+(result.total?listingRows():'');
 }
 function listingRows(){
 const {total,items}=result;
 /* ZOE-Patch MC1: Meine Creator → Jetzt LIVE als Tabelle mit Listenzustand */
 if(view==='live'&&(result.feedOK===false||result.sourceOK===false||stale||bgFailed))return '<div class="empty"><strong>Aktuelle LIVE-Daten fehlen</strong><p>'+esc(result.emptyText||'Die Quelle hat keinen aktuellen Stand geliefert.')+'</p>'+btn('retry','Erneut laden','primary')+'</div>';
 if(support!=='all'&&result.supportState==='missing')return '<div class="empty"><strong>Supporter-Daten nicht verfügbar</strong>'+(!api.demo&&view==='live'?watchlistLink:'')+btn('clear','Filter löschen','primary')+'</div>';
 if(!total&&view==='live'&&!api.demo&&support!=='all'){
   const kind=support==='gift'?'Geschenken':'Besuchen';
   return '<div class="empty"><strong>Keine Treffer im Filter</strong><p>Hier erscheinen nur freie LIVE-Profile mit erfassten '+kind+' markierter Supporter. Deine Supporter-Liste kannst du jederzeit öffnen.</p>'+watchlistLink+btn('clear','Filter löschen','primary')+'</div>';
 }
 if(view==='own'&&liveOnly&&!api.demo){
   const filtered=!!search||support!=='all';
   const clear=filtered?btn('clear','Filter löschen','primary'):'';
   if(stale||bgFailed||result.teamOK===false||result.ownList?.state==='unclear')
     return '<div class="empty"><strong>LIVE-Stand unklar</strong><p>Die aktuelle Liste lässt sich gerade nicht bestätigen.</p>'+btn('retry','Erneut laden','primary')+btn('own-all','Alle Creator','restore')+clear+'</div>';
   if(filtered&&!total&&result.ownList?.state==='incomplete')
     return ownBanner(result.ownList)+'<div class="empty"><strong>Keine Treffer im geladenen Teil</strong>'+clear+'</div>';
 }
 if(view==='own'&&liveOnly&&!api.demo&&result.ownList&&(!search&&support==='all'||total>0)){
   const available=items.filter(p=>p.own&&p.market===market&&p.live===true);
   /* TEAMCHECK B6/R4: Banner beschreibt die Quelle; bei aktivem Filter steht getrennt, wie viele angezeigt werden */
   const fil=[search?'Suche „'+esc(search)+'“':'',support!=='all'?'Supporter':''].filter(Boolean).join(', ');
   const filLine=fil?'<div class="ownfilter"><strong>'+fmt(available.length)+' von '+(result.ownList.total==null?'?':fmt(result.ownList.total))+' LIVE angezeigt</strong><small>Filter: '+fil+'</small>'+btn('clear','Filter löschen','link')+'</div>':'';
   return ownBanner(result.ownList,result.teamAsOf||'unbekannt')+filLine+(available.length?'<div class="ownrows '+(layout==='grid'?'room-grid':'')+'">'+available.map(p=>ownRow(p,testURL(p),liveURL(p))).join('')+'</div>':'');
 }
 if(!total&&view==='master'&&!search&&!only&&support==='all'){
   const n=result.diagnose?.coverage?.masterTotal;
   return '<div class="empty"><strong>'+(n==null?'Gesamtbestand unbekannt':'Aktive Masterliste · '+fmt(n))+'</strong><p>Keine Kandidaten im aktuellen Ausschnitt. Hier erscheinen Sichtungen der letzten 6 Stunden und Entscheidungen.</p>'+btn('retry','Erneut laden','primary')+'</div>';
 }
 if(!total&&view==='own'&&!search&&support==='all')return '<div class="empty"><strong>'+ownStatus()+'</strong>'+btn(liveOnly?'own-all':'retry',liveOnly?'Alle Creator':'Aktualisieren','primary')+'</div>';
 if(!total)return `<div class="empty">${ic('Inbox',32)}<strong>${search||only||support!=='all'?'Keine Treffer':view==='off'?'Keine deaktivierten Profile':view==='hidden'?'Nichts für dich ausgeblendet':view==='mine'?'Deine Auswahl ist leer':view==='live'?(result.counts.live==null?'LIVE-Stand unklar':'Gerade keine bestätigten Lives'):'Keine Profile'}</strong>${/* ZOE 1.4: Grund vom Server (ABNAHME_SCOUT_0003), escaped */view==='live'&&!search&&!only&&support==='all'&&result.emptyText?'<p>'+esc(result.emptyText)+'</p>':''}${/* Hotfix 7.1.4 (C1): im LIVE-Scouting kein Weg zur Masterliste */search||only||support!=='all'?btn('clear','Filter löschen','primary'):view==='live'?'':btn('go-live','Zum Scouting','primary')}</div>`;
 let grid=layout==='grid'&&(view==='live'||view==='own');
 let data=view==='live'?items.filter(p=>p.live===true&&p.eligible==='free'&&!p.own&&!p.hidden&&p.status==='active'&&p.market===market):grid?items.filter(p=>p.live):items;

 if(view==='live'&&!data.length&&total<=limit)return '<p>Gerade keine geprüft freien LIVEs.'+(Number.isSafeInteger(result.counts.pruefung)&&result.counts.pruefung>0?' '+fmt(result.counts.pruefung)+' für dich noch ungeprüft.':'')+'</p>';
 if(view==='live')return `<div class="scout-rows" role="list">${data.map(scoutRow).join('')}</div>`+pages();
 return `<div class="${grid?'grid':'rows'}">${data.map(p=>grid?tile(p):row(p)).join('')}</div>`+(grid&&view==='own'&&items.some(p=>!p.live)?`<h2>Weitere Creator</h2><div class="rows">${items.filter(p=>!p.live).map(p=>row(p)).join('')}</div>`:'')+pages();
 }
 function pages(){
   const {total,items}=result;
   return total>items.length?`<div class="pages">${offset?icon('prev','ChevronLeft','Zurück','square'):''}${fmt(offset+1)}–${fmt(offset+items.length)} von ${fmt(total)}${offset+limit<total?icon('next','ChevronRight','Weiter','square'):''}</div>`:'';
 }
 // Scout 22.12. (Vorgabe Nesip): schlanke Karte ohne Video. Pruefstatus nur aus belegten
 // Pruefungen; ohne Pruefung keine Zusage. Link direkt auf das Original (extern).
 function pruefStatus(p){
   /* ANZEIGE-0632: positiv geprueft, aber kein Frei-Kandidat (reiner Backstage-Vorschlag) */
   if(positivOhneFreigabe(p))return ['kein','Positiv geprüft · kein Frei-Kandidat'];
   if(p.eligible==='free')return ['frei','frei · '+(p.invitation==='premium'?'Premium':p.invitation==='regular'?'Regulär':'Typ unbekannt')];
   if(p.eligible==='bound')return ['bound','nicht einladbar'];
   return ['offen','Prüfung fehlt'];
 }
 // Update 7: eine Zeile je Creator. Tippen oeffnet das Detail, dort LIVE öffnen / Bestätigen / Ablehnen.
 /* STUDIO-0652: reine Backstage-Vorschlaege deutlich als Vorschlag, nie als Masterliste */
 function quelleText(p){return p.quelle==='backstage'?'Backstage-Vorschlag':p.quelle==='neu'?'neu':'Master'}
 function typText(p){
   if(p.invitation==='premium')return 'Premium';if(p.invitation==='regular')return 'Regulär';
   const t=p.masterProfile?.creatorType;return t==='Premium'?'Premium*':t==='Regular'?'Regulär*':'Typ ?';
 }
 function liveSeit(p){
   // Reservierungen und ausgeblendete Profile können auch ohne aktuellen Raum vorliegen.
   if(p.live===false)return 'beendet';
   if(p.live!==true)return 'Stand unklar · kein aktueller Raumbeleg';
   if(liveUnclear(p))return p.own?'Team-LIVE-Quelle unklar':'LIVE-Quelle für diesen Markt unklar';
   // FR-Suche: nur das Alter der Sichtung zeigen, nicht 'gerade live'
   if(p.frSuche&&Number.isFinite(p.seenAt))return 'gesichtet vor '+Math.max(0,Math.round((Date.now()-p.seenAt)/60000))+' min';
   /* Hotfix 7.1.5 (C4): "live seit HH:MM" mit Startzeit; ohne belegten Start die erste Sichtung,
      ehrlich als "gesichtet seit HH:MM" (der Feed kennt den Start oft nicht) */
   const hm=t=>new Date(t).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
   if(Number.isFinite(p.minutes))return 'live seit '+hm(Date.now()-p.minutes*60000);
   return Number.isFinite(p.session)?'gesichtet seit '+hm(p.session):'live';
 }
 function scoutRow(p){
   const f=typeof zoeFlags==='object'&&zoeFlags[p.market]?zoeFlags[p.market].svg:esc(p.market);
   return `<div role="listitem"><button type="button" class="scout-row" data-a="profile" data-id="${esc(p.id)}" aria-label="Details @${esc(p.handle)}">`+
    `<span class="sr-flag" aria-label="${esc(p.market)}">${f}</span><strong>@${esc(p.handle)}</strong>`+
    `<span class="sr-meta"><span class="chip q-${esc(p.quelle||'master')}">${quelleText(p)}</span><span class="chip">${typText(p)}</span><span>${esc(liveSeit(p))}</span></span>${ic('ChevronRight',18)}</button></div>`;
 }
 function scoutCard(p){
   const [k,txt]=pruefStatus(p);
   // Link fuer jede gemeldete LIVE-Karte mit denselben Sicherheitsregeln (Handle, serverseitige URL,
   // nicht ausgeblendet/reserviert/aus); ein Link belegt weder LIVE-Status noch Freigabe.
   const url=liveURL({...p,eligible:'free'});
   const seen=Number.isFinite(p.seenAt)?new Date(p.seenAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'})+' Uhr':'–';
   return `<article class="scout-card" data-id="${esc(p.id)}"><button class="person" data-a="profile" aria-label="Details @${esc(p.handle)}"><div><strong>@${esc(p.handle)}</strong><small>${esc(p.market)} · gesichtet ${esc(seen)} · ${p.quelle==='backstage'?'Backstage-Vorschlag':p.quelle==='neu'?'<b class="neu">neu</b> aus dem Feed':'Masterliste'}</small></div></button>`+
    `<span class="pruef ${k}">${esc(txt)}</span>${decisions(p)}`+
    (url?`<a class="ttlink" href="${esc(url)}" target="_blank" rel="noopener noreferrer">LIVE öffnen · extern ${ic('ExternalLink',14)}</a>`:'<small class="ttlink">Kein gültiger Link</small>')+'</article>';
 }
 // Karten-Korrektur P2-3/P1-2: Pflichtfelder (dritter Eintrag = Schluessel) immer zeigen; Unterzeile =
 // Grund bei "–", sonst Kennzeichnung und Messzeit. Uebrige Felder ohne Wert bleiben ausgeblendet.
 // Folgeauftrag P7: bei unklarem LIVE-Stand nur "–" in den Feldern, der Grund steht einmal darunter.
 function profileStats(p,stats){
   const why=k=>p.notes?.[k]||(k==='eyes'&&p.own&&p.live?'aktuell nicht gemessen'/* 7.1.9: viewers_now fehlt */:p.live===false?'nicht LIVE':p.live==null?'LIVE-Stand unklar':'nicht gemessen');
   return stats.map(([txt,val,k])=>{
     if(!k)return [txt,val];
     if(val==='–'||val==='')return [txt,'–',p.live==null?'':why(k),k];
     const sub=k==='diamonds'?[diaText(p),standText(p,'diamonds')].filter(Boolean).join(' · '):standText(p,k);
     return [txt,val,sub,k];
   }).filter(([,v,,k])=>k||v!=='–'&&v!=='');
 }
 function unclearHint(p){
   if(p.live!=null)return '';
   const t=p.notes?.diamonds||p.notes?.eyes||'LIVE-Stand unklar';
   return `<small class="stand">${esc(t)}</small>`;
 }
 function profile(p){
 let stats=[['Diamanten'/* Folgeauftrag P5: "berechnet" (7.1.9, Geschenke × Katalogpreis) steht in der Unterzeile */,p.live?diaVal(p):'–'/* Karten-Korrektur P2-1: gerundet "ca." */,'diamonds'],[p.measuredDuration?'Dauer bei Messung':'Dauer',p.live?time(p.minutes):'–','minutes'],['Zuschauer',p.live&&p.eyes!=null?fmt(p.eyes):'–'/* Folgeauftrag P4: Grund in der Unterzeile */,'eyes'],['Zuschauer gesamt',p.live&&p.views!=null?fmt(p.views):p.live&&Number.isFinite(p.viewsEst)?'ca. '+fmt(Math.round(p.viewsEst))+' (Schätzung laut Backstage)'/* 7.1.9: nie Messwert */:'–','views'],['Ø Zuschauer',p.live&&p.average!=null?fmt(p.average):p.live&&Number.isFinite(p.averageEst)?'ca. Ø '+fmt(Math.round(p.averageEst))+' (Schätzung laut Backstage)':'–'],['Aufrufe',fmt(p.live?p.plays:null)],['Liga',esc(p.league||p.detail?.official?.league||'–')]];
 show(`<div data-id="${esc(p.id)}">${bar('Creator-Profil')}<div class="bigperson">${avatar(p)}<div><h2>@${esc(p.handle)}</h2><small>${p.market==='FR'?'Frankreich':'Deutschland'} · ${label(p)} ${p.live?(liveUnclear(p)?'· LIVE unklar':'· LIVE'):''}</small></div></div>
 ${p.live?`${p.own?'<div id="preview"></div>':''/* 22.12.: kein Video-Platzhalter fuer fremde LIVEs */}${api.demo?'<small>Beispielprofil · simulierte LIVE-Daten</small>':(liveURL(p)?`<a href="${esc(liveURL(p))}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok)">LIVE öffnen · extern ${ic('ExternalLink',16)}</a>`:!p.own&&filterFehlt()&&!liveUnclear(p)?'<small>Externer Link bei fehlendem persönlichem Filter nicht verfügbar.</small>':'<small>Kein gültiger TikTok-Link (Handle ungeprüft oder Stand unklar).</small>')+(testURL(p)?btn('room-test','LIVE ansehen','restore'):'')}`:''}
 ${/* Hotfix 7.1.5: Felder ohne Wert ausblenden (kompakt). Karten-Korrektur P2-3: Diamanten, Dauer,
   Zuschauer und Zuschauer gesamt bleiben immer stehen, fehlend "–" mit kurzem Grund; je Wert Messzeit (P1-2). */(stats=profileStats(p,stats)).length?`<div class="stats">${stats.map(([txt,val,sub,k])=>`<div><small>${txt}</small><strong${k==='diamonds'&&p.live&&p.diamonds!=null&&p.diamondsRounded?' title="gerundet"':''}>${val}</strong>${sub?`<small class="stand">${esc(sub)}</small>`:''}</div>`).join('')}</div>${unclearHint(p)}`:''}
 ${p.watch?`<div class="highlight">${ic('Star')}<div><strong>${esc(p.watch)}</strong><small>${p.gift?esc(p.gift.name)+' · '+fmt(p.gift.amount)+' '+esc(p.gift.unit):'Markierter Supporter · Geschenk unbestätigt'}</small></div></div>`:''}
 ${api.demo?'':supportBlock(p,result?.supportState,result?.supportRoomWs)}
 ${!p.own?pruefPanel(p)+(p.masterProfile?masterProfilePanel(p.masterProfile):''):''}
 ${creatorDetailPanel(p.detail,result?.supportState,result?.supportRoomWs)}
 ${!p.own?`<div class="foot">${decisions(p,true)}${/* ZOE 1.4: globales Deaktivieren nur in der Masterliste, eigene Admin-Aktion mit Begründung */view==='master'&&api.global&&p.status==='active'&&!p.hidden?btn('confirm-off',ic('X',16)+'Global deaktivieren …','restore'):''}<small>${esc(profilHinweis(p))}</small></div>`:''}</div>`);
 if(p.live&&p.own)cleanVideo=api.attachPreview?.($('#preview'),p);   /* 22.12.: fremde LIVEs nur extern */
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
 const mtile=m=>{if(!m)return '';const inner=`<small>${esc(m.label)}</small><strong>${mval(m)}</strong><span class="tags">${mtag(m)}${m.old?'<em class="kind k-old">veraltet</em>':''}</span><small class="why">${esc(m.note||m.period)}</small>`,cl=`tile${m.state==='missing'?' miss':''}`,t=esc(m.source+' · '+m.period);
 return m.key==='liveNow'?`<button type="button" data-a="go-own" class="${cl} open-team" title="${t}">${inner}</button>`:`<div class="${cl}" title="${t}">${inner}</div>`};
 const pick=(list,k)=>(list||[]).find(m=>m.key===k);
 /* ZOE-1.4 D3 (Codex P2): fehlender Bonuswert zeigt "–" mit Grund, bestätigte 0 bleibt 0 */
 const pcell=m=>mval(m)+(m&&(m.state==='missing'||m.value==null)?`<small class="why">${esc(m?.note||'fehlt')}</small>`:'');
 function srcLine(sec,what){
 if(!sec)return '';
 const at=sec.measuredAt?berlin(sec.measuredAt):'Messzeit unbekannt';
 return `<div class="srcline${sec.stale||!sec.valid?' old':''}">${esc(what)} · Stand ${esc(at)}${sec.stale?' · <b>veraltet, letzter verlässlicher Stand</b>':''}${sec.valid?'':' · '+esc(sec.reason||'')}</div>`;
 }
 function dayLabel(d,now){
 const at=Date.parse(d.measuredAt);
 if(!d.valid||!Number.isFinite(at)||at>now)return 'Messzeit prüfen';
 const age=Math.floor((now-at)/60000);
 return age>0?'Stand vor '+age+' Min.':'Stand vor weniger als 1 Min.';
 }
 /* Update 7 (Vorgabe Nesip 22.12.): METRIKEN oben. Tagesdiamanten mit "Stand HH:MM" und
    "Gegen Vorwoche", darunter ALLE Tageskennzahlen: Kennzahlen der jüngsten Messung
    (live_day_values.metrics, Vergleich = same_period laut Backstage, Zeitraum nicht belegt) und die
    Overview-Kacheln. Fehlende Werte "–" mit Grund, nie 0. Alle Fremdtexte über esc(). */
 const bhm=t=>Number.isFinite(t)?hhmm(t):'–';/* S7: Berliner Zeit, ab Tageswechsel mit Datum */
 function uval(v,unit){
 if(v==null||!Number.isFinite(Number(v)))return '–';
 const n=Number(v);
 if(unit==='usd')return n.toLocaleString('de-DE',{maximumFractionDigits:0})+' $';
 if(unit==='percent')return n.toLocaleString('de-DE',{maximumFractionDigits:1})+' %';
 return n.toLocaleString('de-DE',{maximumFractionDigits:0});
 }
 function vsYesterday(i){
 if(!i||i.same==null)return 'gegenüber gestern: kein Vergleichswert';
 const c='';/* Hotfix 7.1.4: keine Prozent-Veraenderung, Vergleich ist der Vortag laut Backstage (halber gegen ganzen Tag) */
 return 'Vergleich laut Backstage (gestern): '+uval(i.same,i.unit)+c;
 }
 /* Hotfix 7.1.5: Overview-Kacheln und die Kennzahl, die sie ersetzt ([Kennung, true = Vergleichswert "gestern"]) */
 const OV_KEYS=['hour','diamondsYesterday','active','activeYesterday','newCreators','goLive','validGoLive','validActive','liveNow','total'];
 const OV_REPLACE={diamondsYesterday:['agency_income_diamond_cnt_f0d0htn',true],active:['agency_live_ucnt_f0d0htn',false],activeYesterday:['agency_live_ucnt_f0d0htn',true],newCreators:['agency_new_increase_anchor_ucnt_f0d0htn',false],goLive:['agency_live_rate_f0d0htn',false],validGoLive:['agency_valid_live_rate_f0d0htn',false],validActive:['agency_valid_live_ucnt_f0d0htn',false]};
 function dayBoard(b,h){
 const d=b?b.day:null,M=d?d.metrics:[],dia=pick(M,'diamonds'),wk=pick(M,'dayVsLastWeek');
 const I=h&&h.indicators,items=I&&I.state==='ok'?I.items||[]:[],inc=items.find(i=>i.heroOnly);
 const stand=d&&d.diamondsAt?'Stand '+bhm(Date.parse(d.diamondsAt)):/* Hotfix U6: eigene Messzeit des Tageswerts */dia&&typeof dia.note==='string'&&/^Stand \d\d:\d\d/.test(dia.note)?dia.note.slice(0,11):d&&d.measuredAt?'Stand '+bhm(Date.parse(d.measuredAt)):'Stand unbekannt';
 /* Tageswert und Kennzahlen alle zehn Minuten, Overview-Kacheln stündlich (geprüft 25.12.: scraped_at der letzten
    48 h, Abstand im Median 60 Min. je Markt; kein 30-Minuten-Takt). */
 /* REGEL-0646 (Bauleitung 25.12.): Tageswerte kommen im 10-Min.-Takt. Bis 12 Min. normale Anzeige; über 12 bis
    einschließlich 25 Min. steht das Alter deutlich daneben (kein Echtzeit-Eindruck); über 25 Min. "veraltet".
    Fehlende oder unplausible Messzeit (mehr als 2 Min. in der Zukunft) ist sofort markiert. Eine laufende
    Aktualisierung ergänzt nur "wird aktualisiert" und verdeckt keine dieser Markierungen mehr. */
 const DAY_AGE_MS=12*60000,DAY_OLD_MS=25*60000,DAY_FUTURE_MS=2*60000,REFRESHING=!!(result&&result.refreshing);
 const dayState=t=>{if(!Number.isFinite(t))return 'missing';const a=Date.now()-t;return a<-DAY_FUTURE_MS?'future':a>DAY_OLD_MS?'old':a>DAY_AGE_MS?'age':'ok'};
 const dayMin=t=>Math.floor((Date.now()-t)/60000);
 // Codex-P2 (REGEL-0646): Alter aus derselben Quelle wie die angezeigte Uhrzeit. Stammt sie nur aus der Notiz,
 // ist kein Zeitstempel belegt -> "Alter unbekannt" statt der Overview-Zeit.
 const noteStand=!(d&&d.diamondsAt)&&dia&&typeof dia.note==='string'&&/^Stand \d\d:\d\d/.test(dia.note);
 const diaAt=d&&d.diamondsAt?Date.parse(d.diamondsAt):noteStand?NaN:d&&d.measuredAt?Date.parse(d.measuredAt):NaN,diaS=dayState(diaAt),diaOld=diaS==='old';
 const upd=REFRESHING?'<em class="kind">wird aktualisiert …</em>':'';
 const diaTag=(!dia||dia.state==='missing'?'<em class="kind k-old">Tageswert fehlt</em>':'')+(diaS==='old'?'<em class="kind k-old">veraltet</em>'+upd:diaS==='future'?'<em class="kind k-old">Messzeit unplausibel</em>':diaS==='missing'?(/^Stand \d\d:\d\d$/.test(stand)?'<em class="kind k-old">Alter unbekannt</em>':'<em class="kind k-old">Messzeit fehlt</em>'):diaS==='age'?'<em class="kind k-age">vor '+dayMin(diaAt)+' Min.</em>'+upd:'');
 const wkTxt=wk?(wk.value==null?'– · '+esc(wk.note||'kein Vergleich'):(wk.value>0?'+':'')+mval(wk)):'– · noch kein Verlauf';
 const hero=`<div class="hero u7-hero"><span>${stone()} Diamanten heute <em class="kind k-ist" title="${esc(d?dayLabel(d,Date.now()):'')}">${esc(stand)}</em>${diaTag}${dia&&dia.state==='rounded'?'<em class="kind k-round">gerundet</em>':''}</span><strong>${mval(dia)}</strong>${/* Hotfix 7.1.4: Vorwochenzeile nur mit echtem Wert */wk&&wk.value!=null?`<span class="u7-cmp"><b>Gegen Vorwoche</b> ${wkTxt}</span>`:''}${inc&&inc.same!=null?'<span class="u7-cmp">'+esc(vsYesterday(inc))+'</span>':''}</div>`;
 const ind=items.filter(i=>!i.heroOnly);
 /* Hotfix 7.1.5 (A2 kompakt, Oberchat 14:10): EIN Kennzahlen-Block mit EINER Zeitangabe. Die Overview-Kacheln,
    die die Kennzahlen doppeln (aktive/neue Creator, Quoten), entfallen, sobald Kennzahlen da sind.
    "Letzte Stunde" nur mit Wert. Zeit = juengste Messung; aeltere Kennzahlen werden extra genannt. */
 const tAt=x=>x?Date.parse(x):NaN,iT=I&&Number.isFinite(I.at)?I.at:NaN;
 const overviewAt=tAt(d&&d.measuredAt);
 const overviewStale=d&&(d.stale||!Number.isFinite(overviewAt)||Date.now()-overviewAt>90*60000);
 const keep=m=>m&&!(m.key==='hour'&&m.value==null);
 // Die Team-Liste hat eine eigene Messzeit. Bei Ergänzungen bleibt der Hinweis auf beide Quellen erhalten.
 const LIVE_OLD_MS=15*60000;
 const mark=m=>{
   if(m.key!=='liveNow'||m.state==='missing')return m;
   const team=Number.isFinite(m.teamMeasuredAt),at=team?m.teamMeasuredAt:overviewAt;
   if(!Number.isFinite(at)||Date.now()-at<LIVE_OLD_MS)return m;
   const stand=team&&m.note?m.note:'Stand '+bhm(at);
   return {...m,old:true,note:stand+' · älter als 15 Min.'};
 };
 const tilesFor=keys=>keys.map(k=>pick(M,k)).filter(keep).map(mark).map(mtile).join('');
 /* POSTFACHDESIGN-2224: "Jetzt LIVE" als kompakte Zeile mit eigener Messzeit statt einer einzelnen
    kleinen Kachel; Kennzeichnungen (Art, veraltet ab 15 Min., Grund bei fehlendem Wert) bleiben. */
 const liveRow=m=>{if(!m)return '';const team=Number.isFinite(m.teamMeasuredAt),at=team?m.teamMeasuredAt:overviewAt;
   const note=m.old||m.state==='missing'||team&&m.note?(m.note||m.period):'Stand\u00a0'+(Number.isFinite(at)?bhm(at):'unbekannt');
   return `<button type="button" data-a="go-own" class="u7-liverow open-team${m.state==='missing'?' miss':''}" title="${esc(m.source+' · '+m.period)}"><small>${esc(m.label)}</small><strong>${mval(m)}</strong><span class="tags">${mtag(m)}${m.old?'<em class="kind k-old">veraltet</em>':''}</span><small class="why">${esc(note)}</small>${ic('ChevronRight',18)}</button>`};
 const liveNowRow=d?liveRow([pick(M,'liveNow')].filter(keep).map(mark)[0]):'';
 if(I&&I.state!=='ok'||!ind.length){
   const indHtml=I&&I.state!=='ok'?`<div class="srcline">Tageskennzahlen: ${I.state==='not_connected'?'nicht verbunden':I.state==='none'?'noch kein Stand':'nicht lesbar'} · ${esc(I.reason||'')}</div>`:I&&I.reason?`<div class="srcline">Tageskennzahlen: ${esc(I.reason)}</div>`:'';
   if(!d)return hero+indHtml;
   // Codex-P2 (B3/B4): auch ohne Kennzahlen steht Jetzt LIVE als Zeile mit eigener Messzeit
   return hero+indHtml+srcLine({...d,stale:overviewStale},'Backstage Tageskarte '+b.market)+`<div class="tiles">${tilesFor(OV_KEYS.filter(k=>k!=='liveNow'))}</div>`+liveNowRow;
 }
 /* Pruefauftrag Handy-Fotos 26.12.: Backstage meldet teils mehr gueltige als gesamte LIVEs (gleiche Messung).
    Werte bleiben unveraendert; an den Kacheln steht ein Hinweis, damit der Widerspruch erklaert ist. */
 const kv=k=>{const x=ind.find(i=>i.key===k);return x&&typeof x.value==='number'?x.value:null};
 const gtCnt=kv('agency_valid_live_ucnt_f0d0htn')!=null&&kv('agency_live_ucnt_f0d0htn')!=null&&kv('agency_valid_live_ucnt_f0d0htn')>kv('agency_live_ucnt_f0d0htn');
 const gtRate=kv('agency_valid_live_rate_f0d0htn')!=null&&kv('agency_live_rate_f0d0htn')!=null&&kv('agency_valid_live_rate_f0d0htn')>kv('agency_live_rate_f0d0htn');
 const gtNote=k=>(gtCnt&&(k==='agency_live_ucnt_f0d0htn'||k==='agency_valid_live_ucnt_f0d0htn'))||(gtRate&&(k==='agency_live_rate_f0d0htn'||k==='agency_valid_live_rate_f0d0htn'))?'<small class="why gt">Backstage zählt gültige LIVEs getrennt (gültig größer als gesamt gemeldet)</small>':'';
 const kpis=ind.map(i=>`<div class="tile" role="listitem"><small>${esc(i.label)}</small><strong>${esc(uval(i.value,i.unit))}</strong><small class="why" title="${esc(vsYesterday(i))}">${/* Hotfix 7.1.4: nur der Wert von gestern, keine Prozent-Veraenderung */i.same!=null?'gestern '+esc(uval(i.same,i.unit)):i.value==null?'kein Wert in der Messung':'gestern: –'}</small>${/* B4 (AUFTEILUNG-2212): Quelle und Messzeit am Wert; Warnungen (REGEL-0646) bleiben in der Zeile darunter */''}${gtNote(i.key)}<small class="why src">Backstage · Stand&nbsp;${Number.isFinite(iT)?esc(bhm(iT)):'unbekannt'}</small></div>`).join('');
 /* Codex-P2: eine Overview-Kachel entfaellt nur, wenn die Kennzahl sie mit Wert ersetzt; uebrige Kacheln
    behalten ihre eigene (aeltere) Messzeit samt Veraltet-Hinweis */
 const byKey=Object.fromEntries(items.map(i=>[i.key,i]));
 const replaced=k=>{const r=OV_REPLACE[k];if(!r)return false;const i=byKey[r[0]];return !!i&&(r[1]?i.same!=null:i.value!=null)};
const restKeys=OV_KEYS.filter(k=>!replaced(k)&&k!=='liveNow'),rest=d?tilesFor(restKeys):'';
 const kT=Math.max(...[tAt(d&&d.diamondsAt),iT].filter(Number.isFinite),-Infinity);
 const older=Number.isFinite(iT)&&Number.isFinite(kT)&&kT-iT>2*60000?' · Kennzahlen Stand '+esc(bhm(iT)):'';
 /* REGEL-0646: gleiche Stufen für die Kennzahlen (Messzeit iT) */
 const iS=dayState(iT),iOld=iS==='old'||iS==='future';
 const iTxt=iS==='old'?' · <b>veraltet, letzter verlässlicher Stand</b>'+(REFRESHING?' · wird aktualisiert …':''):iS==='future'?' · <b>Messzeit unplausibel</b>':iS==='missing'?' · <b>Messzeit fehlt</b>':iS==='age'?' · <b>vor '+dayMin(iT)+' Min.</b>'+(REFRESHING?' · wird aktualisiert …':''):'';
 /* POSTFACHDESIGN-2224: Die Messzeit steht an jedem Wert. Die Sammelzeile bleibt nur bei Warnungen (Alter, veraltet,
    unplausibel, fehlt; REGEL-0646) oder wenn Tageswert und Kennzahlen verschiedene Messzeiten haben. */
 const showSrc=iS!=='ok'||!!older;
 /* TEAMCHECK B7/R6: Bedeutung von "gestern" bleibt sichtbar. Ob Backstage den ganzen Vortag oder dieselbe Uhrzeit
    meint, ist dort nicht angegeben (day-value.ts); deshalb ehrlich so benannt. */
 const cmpNote=showSrc?'':'<p class="u7-cmpnote">„gestern“ = Vergleichswert laut Backstage (ganzer Vortag oder gleiche Uhrzeit ist dort nicht angegeben)</p>';
 return hero+`<div class="u7-kpis${iOld?' old':''}" role="list">${kpis}</div>`+cmpNote+(showSrc?`<div class="srcline${iOld?' old':''}">Stand ${esc(bhm(kT))}${older}${iTxt} · Backstage · Vergleich = Wert von gestern laut Backstage</div>`:'')+(rest?srcLine({...d,stale:overviewStale},'Backstage Tageskarte '+b.market+' · '+restKeys.map(k=>pick(M,k)).filter(keep).map(m=>m.label).join(', '))+`<div class="tiles">${rest}</div>`:'')+liveNowRow;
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
 <small class="why">Ist und Prognose kommen beide aus Backstage. Die Prognose ist die Hochrechnung von Backstage bis Monatsende, kein erreichter Wert. Vormonat = gleicher Zeitraum im Vormonat.</small>`
 }
 /* ZOE-1.4 D2: unvollständige oder unklare LIVE-Liste ehrlich anzeigen */
 /* Paket 118: Stand des Team-LIVE-Lesers je Markt (gewählter Markt zuerst): Zeit des letzten gültigen Stands,
    Alter in Minuten (Serverzeit der Antwort) und bei Einschränkung ein ruhiger Hinweis in Klartext. Keine Codes. */
 const TEAM_STAND_TEXT={teilstand:'einzelne Zeilen nicht lesbar',unvollstaendig:'seitdem nicht vollständig lesbar',
  fehler:'seitdem Abruf fehlgeschlagen',alt:'seitdem keine neue Lesung'};
 function teamStandLines(){
  const l=(Array.isArray(result?.teamStand)?result.teamStand:[]).filter(x=>x&&(x.market==='DE'||x.market==='FR'));
  if(!l.length)return '';
  l.sort((a,b)=>(b.market===market)-(a.market===market));
  // ageMin gilt beim Abruf. Bei einem Ausfall nur die belegten Uhrzeiten behalten.
  const warn=stale?'Stand veraltet':bgFailed?'Aktualisierung fehlgeschlagen':'';
  return '<div class="u7-teamstand" role="note" aria-label="Team-LIVE-Stand je Markt">'+
    (warn?'<p class="u7-stand"><strong>'+warn+'</strong></p>':'')+l.map(x=>{
   /* Codex p118: ohne gültigen Stand den bekannten Grund der letzten Lesung trotzdem nennen */
   if(!Number.isFinite(x.at))return '<p class="u7-stand"><b>'+esc(x.market)+'</b>: noch kein gültiger Stand'+
    (x.state==='unvollstaendig'?' · letzte Lesung nicht vollständig lesbar':x.state==='fehler'?' · letzter Abruf fehlgeschlagen':'')+'</p>';
   const age=!warn&&Number.isSafeInteger(x.ageMin)&&x.ageMin>=0?(x.ageMin<1?' · gerade eben':' · vor '+fmt(x.ageMin)+' Min.'):'';
   const head=warn?'letzter Stand ':x.state==='ok'?'vollständiger Stand ':x.state==='teilstand'?'Stand ':'letzter gültiger Stand ';
   const why=TEAM_STAND_TEXT[x.state];
   return '<p class="u7-stand"><b>'+esc(x.market)+'</b>: '+head+esc(bhm(x.at))+age+(why?' · '+esc(why):'')+'</p>'}).join('')+'</div>';
 }
 function liveHint(b){const l=b&&pick(b.day.metrics,'liveNow');return l&&l.note&&/geladen|unklar|nicht lesbar/.test(l.note)?`<div class="srcline old">${esc(l.note)}</div>`:''}
 /* Update 7 · Dashboard "Heute" (Vorgabe Nesip 22.12., Reihenfolge verbindlich):
    1 Metriken · 2 Anreize · 3 Jetzt LIVE · 4 Heute im Fokus · 5 Backstage · 6 Scouting-Kurzblick.
    Desktop zwei Spalten (ca. 60/40: 1, 2, 4 links; 3, 5, 6 rechts), mobil eine Spalte in genau
    dieser Reihenfolge (CSS order). Jeder Bereich hat einen eigenen Zustand; fehlt eine Quelle,
    steht "nicht verbunden" mit Grund, nie eine 0. Nichts wird gesendet. */
 let moreOpen=false,leadQ=null,leadToken=0,leadTimer,leadLimit,leadCtl;
 function stopLeadRead(){
   ++leadToken;clearTimeout(leadTimer);clearTimeout(leadLimit);
   leadCtl?.abort();leadCtl=null
 }
 const TT=/^https:\/\/www\.tiktok\.com\/@[a-z0-9._]{1,64}$/;
 function sec(id,ord,title,extra,body){return `<section class="u7-sec" id="u7-${id}" style="order:${ord}"><div class="section"><h2>${title}</h2>${extra||''}</div>${body}</section>`}
 const xstate=X=>X.state==='not_connected'?'Nicht verbunden':X.state==='none'?'Noch kein Stand':'Nicht lesbar';
 function anreize(h){
 const X=h&&h.extras;
 if(!X||X.state!=='ok')return '<p class="u7-off">'+(X?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Nicht verbunden')+'</p>';
 const I=X.data.incentive;
 if(!I||!I.rows.length)return '<p class="u7-off">Keine Anreizdaten im aktuellen Backstage-Stand.</p>';
 return '<div class="u7-inc">'+I.rows.map(r=>`<div class="u7-incrow"><div class="u7-inchead"><strong>${esc(r.label)}</strong><b>${esc(uval(r.ist,r.unit))}</b></div><small>Ziel ${esc(uval(r.ziel,r.unit))} · Rest ${esc(uval(r.rest,r.unit))}${r.pct==null?'':' · '+esc(uval(r.pct,'percent'))}</small>${r.pct==null?'':`<i class="u7-bar" role="progressbar" aria-label="${esc(r.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${esc(r.pct)}"><u style="width:${Math.max(0,Math.min(100,Number(r.pct)||0))}%"></u></i>`}<small class="why">${esc(r.note)}</small></div>`).join('')+'</div>'+
  `<div class="srcline${I.fresh?'':' old'}">Backstage Anreize ${esc(market)} · Stand ${esc(bhm(I.at))}${I.fresh?'':' · <b>veraltet, letzter verlässlicher Stand</b>'}</div>`;
 }
 function focusAction(t){
 if(!t.action)return '';
 // ZOE-Patch: Nur das bekannte Akademieziel um die aktive Marktflagge ergänzen.
 if(t.action==='/portal/admin/akademie'){
  if(market!=='DE'&&market!=='FR')return '';
  return `<a class="u7-act" href="/portal/admin/akademie${chosenMarket===market?'?markt='+market:''}">${esc(t.actionLabel)}</a>`;
 }
 if(/^\/portal\/admin\/[a-z\/-]+$/.test(t.action))return `<a class="u7-act" href="${esc(t.action)}">${esc(t.actionLabel)}</a>`;
 if(/^(go-(live|own|mine|today)|leads|notices|abnormal|alerts|month|anreize)$/.test(t.action))return `<button type="button" data-a="${esc(t.action)}" class="u7-act">${esc(t.actionLabel)}</button>`;
 return '';
 }
 // Nur feste Kalendererinnerungen sind durch Typ und Tag eindeutig. Bei Summen
 // und Events fehlen Vorgangs-IDs: dieselbe Zahl kann neue Vorgänge enthalten.
 let hiddenSnapshot=new WeakSet();
 function focusDayKey(h,t){
   if(!h?.viewer||!h.day||!['geschenkegalerie','yang','push-anfragen','monatsabschluss'].includes(t.key))return null;
   return 'zoe.fokus.hidden.v2:'+h.viewer+':'+market+':'+h.day+':'+t.key;
 }
 function focusHidden(h,t){
   const key=focusDayKey(h,t);
   if(!key)return hiddenSnapshot.has(t);
   try{return window.localStorage.getItem(key)==='1'}catch{return false}
 }
 function focusItem(t,big,h){
 const label=focusDayKey(h,t)?'Heute ausblenden':'Diesen Stand ausblenden';
 const event=t.key==='events';
 const prefix=event||t.key==='anreiz'?'':'Frist: ';
 const due=t.key==='push-ruecklauf'?String(t.due||'').replace(/^Frist +/,''):t.due;
 const value=t.value!=null?`<b class="num">${fmt(t.value)}</b> ${esc(t.unit)}`:event?'Anzahl unbekannt':'Erinnerung';
 return `<div class="u7-task${big?' big':''}"><div class="u7-taskmain"><strong>${esc(t.title)}</strong><span class="u7-val">${value}</span><small class="why">${prefix}${esc(due)}</small></div><div class="u7-taskbtns">${focusAction(t)}<button type="button" data-a="fokus-hide" data-k="${esc(t.key)}" data-i="${h?.focus.indexOf(t)}" class="u7-done" aria-label="${label} – ${esc(t.title)}">${label}</button></div></div>`;
 }
 function fokus(h){
 if(!h)return '<p class="u7-off">Aufgaben nicht verbunden.</p>';
 // Wie im LIVE-Raster dürfen alte Hinweise nicht als aktuelle Aufgaben stehen bleiben.
 const tasks=h.focus||[];
 // Bei einem Feed-Ausfall fehlen LIVE-Aufgaben bereits in der Serverantwort.
 const liveMissing=stale||bgFailed||result.feedOK===false||result.sourceOK===false;
 const available=liveMissing?tasks.filter(t=>t.key!=='supporter'&&t.key!=='scouting'):tasks;
 const open=[],hidden=[];
 for(const t of available)(focusHidden(h,t)?hidden:open).push(t);
 const restore=hidden.map(t=>`<button type="button" class="u7-done" data-a="fokus-restore" data-i="${tasks.indexOf(t)}" data-k="${esc(t.key)}">${esc(t.title)} wieder einblenden</button>`).join('');
 const hint=liveMissing?'<p class="u7-off">LIVE-Stand unklar. Ob LIVE-Aufgaben anstehen, lässt sich gerade nicht prüfen.</p>':'';
 if(!open.length)return (hint+restore)||'<p class="u7-off">Heute ist nichts fällig.</p>';
 const [first,...more]=open;
 return hint+focusItem(first,true,h)+(more.length?`<details class="u7-more" id="u7-more"${moreOpen?' open':''}><summary>Weitere (${fmt(more.length)})</summary>${more.map(t=>focusItem(t,false,h)).join('')}</details>`:'')+restore;
 }
 function backstage(h){
 const X=h&&h.extras;
 if(!X||X.state!=='ok'||!X.data){
  const reason=X?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Nicht verbunden';
  const notice='<p class="u7-off">Backstage-Zusatzdaten (Zur Überprüfung, Achtung Creator) · '+reason+'. Die Kennzahlen oben sind davon nicht betroffen.</p>';/* TEAMCHECK B7/R8 */
  // Die Lead-Liste hat eine eigene Quelle und bleibt unabhängig erreichbar.
  const leads=h?.leads;
  if(!leads||!api.leads)return notice;
  const summary=leads.total!=null?fmt(leads.total)+(leads.total===1?' Lead':' Leads'):esc(leads.reason||'Anzahl unbekannt');
  return notice+'<div class="rows">'+line('leads','UsersRound','Lead-Liste öffnen',summary)+'</div>';
 }
 const x=X.data,names=x.applicants.slice(0,3).map(a=>'@'+esc(a.handle)).join(', ');
 const n=x.notices,unread=n&&Number.isFinite(n.unread)?n.unread:null;
 const ab=x.abnormal,L=h.leads;
 return `<div class="rows">`+
  `<button type="button" data-a="leads" class="line">${ic('UsersRound',21)}<div><strong>Zur Überprüfung <b class="num u7-count">${x.review==null?'–':fmt(x.review)}</b></strong><small>${x.review==null?'Eintrag fehlt im Backstage-Stand':names?'Neueste'+(x.applicantsAt?' (Stand '+esc(berlin(new Date(x.applicantsAt).toISOString()))+')':' (Stand unbekannt)')+': '+names:'keine Namen im Stand'}${L&&L.total!=null?' · Lead-Liste '+fmt(L.total):L&&L.reason?' · '+esc(L.reason):''}</small></div><span class="u7-all">Alle ansehen</span>${ic('ChevronRight',18)}</button>`+
  `<button type="button" data-a="notices" class="line">${ic('Bell',21)}<div><strong>Benachrichtigungen von Backstage ${unread?`<b class="u7-red" aria-label="${fmt(unread)} ungelesen">${fmt(unread)}</b>`:''}</strong><small>${n?(unread==null?'Anzahl ungelesen fehlt':fmt(unread)+' ungelesen')+(n.total!=null?' · '+fmt(n.total)+' gesamt':''):'nicht im Backstage-Stand'}</small></div>${ic('ChevronRight',18)}</button>`+
  (ab&&ab.total!=null?`<button type="button" data-a="abnormal" class="line">${ic('Eye',21)}<div><strong>Achtung Creator <b class="num u7-count">${fmt(ab.total)}</b></strong><small>Auffälligkeiten laut Backstage</small></div>${ic('ChevronRight',18)}</button>`:'')+
  `</div><div class="srcline${x.stale?' old':''}">Backstage ${esc(market)} · Stand ${esc(bhm(x.at))}${x.stale?' · <b>veraltet, letzter verlässlicher Stand</b>':''}</div>`;
 }
 // Der letzte Raumbeleg kann vor dem nächsten regulären Abruf veralten.
 // Nur den angezeigten Verbindungsstand anpassen. Treffer und Einstellungen bleiben erhalten.
 function currentAlertState(elapsed){
 const st=result?.alertState,data=result?.euler;
 if(st?.roomWs!=='ok'||!Array.isArray(data?.markets))return st;
 const own=data.markets.filter(row=>row?.market===market);
 return own.length===1&&eulerExpired(data,own[0],elapsed)?{...st,roomWs:'stale'}:st;
 }
 let todayRoom;
 function scoutShort(){
 const fresh=!stale&&!bgFailed&&result.feedOK===true&&result.sourceOK!==false;
 const active=fresh&&result.alertState?.state==='aktiv';
 todayRoom=currentAlertState(Math.max(0,Date.now()-lastOk))?.roomWs;
 const available=active&&todayRoom==='ok'&&Array.isArray(result.alerts)&&result.supportState!=='missing';
 const status=!fresh?(result.alertHistory?.length&&result.alertState?.state==='aktiv'?'Stand veraltet · '+esc(staleCauses().join(' · ')||'Ursache unbekannt')+' · Frühere Treffer ansehen':'LIVE-Stand unklar · Hinweise ansehen'):
   !active?(result.alertState?.state==='nicht_scharf'?'Alarme nicht aktiv':'Alarmstatus unbekannt'):available?'Alarme aktiv · Raum verbunden':'Alarme aktiv · Erfassung prüfen';
 const saved=api.demo?'':'<a class="line" href="/portal/admin/scouting#supporter-watchlist">'+ic('Star',21)+'<div><strong>Meine Supporter-Liste</strong><small>Öffnet die Scouting-Verwaltung</small></div>'+ic('ChevronRight',18)+'</a>';
 const hints=api.demo?'':saved+line('alerts','Bell','Supporter-Hinweise',status);
 const hits=api.demo||(fresh&&Array.isArray(result.alerts)&&result.supportState!=='missing')
   ?line('showwatch','Gift','Geschenke von Supportern',api.demo||available||result.counts.watch>0?fmt(result.counts.watch)+(result.counts.watch===1?' Profil':' Profile')+' mit Geschenken':'Geschenke ansehen'):'';
 return `<div class="rows">${line('go-live','Radar','Scouting öffnen',(stale||bgFailed?'LIVE-Stand unklar':result.counts.live==null?'Stand unklar'+(result.liveReason?' · '+esc(result.liveReason):''):result.feedOK===false?'LIVE-Stand unklar':fmt(result.counts.live)+(result.counts.live===1?' freies LIVE-Profil':' freie LIVE-Profile')))}${hints}${hits}${line('go-mine','Bookmark','Meine Auswahl',fmt(result.counts.mine)+' zugeordnet')}</div>`;
 }
 function today(){
 const s=result.summary,b=s.board,h=result.heute;
 const left=b||h?(month&&b?monthBoard(b):dayBoard(b,h)):`<div class="hero"><span>${stone()} Diamanten ${month?'im Monat':'heute'}</span><strong>${fmt(month?s.month:s.today)}</strong><span>${month?'Bonus bisher · '+(s.bonus==null?'–':fmt(s.bonus)+' $'):'Letzte Stunde · '+(s.growth==null?'–':'+'+fmt(s.growth))}</span></div>
 <div class="kpis"><div><small>${month?'Prognose':'Gestern'}</small><strong>${month?(s.forecast==null?'–':fmt(s.forecast)+' $'):fmt(s.yesterday)}</strong></div><div><small>Aktiv</small><strong>${fmt(s.active)}</strong></div><div><small>Gültig live</small><strong>${s.rate==null?'–':fmt(s.rate)+' %'}</strong></div><div><small>Jetzt live</small><strong>${fmt(stale||bgFailed||result.teamOK===false?null:result.counts.own)}</strong></div></div>`;
 const live=`<section class="u7-sec" id="u7-live" style="order:3"><div class="section"><h2><button type="button" data-a="go-own">Jetzt LIVE</button></h2>${btn('go-own','Alle ansehen','link')}</div><p class="u7-stand">Team-Liste Stand&nbsp;${esc(result.teamAsOf||'unbekannt')}</p>${teamStandLines()}${liveHint(b)}<div class="rows">${result.items.slice(0,3).map(p=>row(p,true)).join('')||'<p>'+ownStatus()+'</p>'}</div></section>`;
 const period=(a,label,selected)=>`<button type="button" data-a="${a}" class="${selected?'on':''}" aria-pressed="${selected}">${label}</button>`;
 return head('<div class="switch">'+period('day','Tag',!month)+period('month','Monat',month)+'</div>')+`<div class="sub">${esc(market)} · ${/* TEAMCHECK B5/R1: jede Uhrzeit benennen */(t=>(month?'Monatsabruf':'Backstage-Übersicht')+(/\d\d:\d\d/.test(t)?' Stand '+esc(t):': '+(t?esc(t):'Stand unbekannt')))(String(month&&b?.month?.measuredAt?berlin(b.month.measuredAt):s.asOf??''))}</div>
 <div class="day u7">
 <div class="daycol">${sec('metrics',1,'Metriken','',left)}${sec('anreize',2,'Anreize','',anreize(h))}${sec('fokus',4,'Heute im Fokus','',fokus(h))}</div>
 <div class="daycol">${live}${sec('backstage',5,'Backstage','',backstage(h))}${sec('scout',6,'Scouting','',scoutShort())}</div>
 </div>`
 }/* ZOE-1.1 U3 + ZOE-1.4 D1 + Update 7: sechs Bereiche; "Stand fehlt" ≠ "Niemand live" */
 // Update 7: Lead-Liste "Zur Überprüfung" (vollständig, durchsuchbar, seitenweise à 50, neueste zuerst)
 function leadSearchInvalid(q){
 const value=(q.search||'').trim();
 return !!value&&!/[a-z0-9._]/.test(value.toLowerCase());
 }
 function leadList(){
 if(leadSearchInvalid(leadQ))return '<p role="status">Bitte gib einen Teil des Handles ein.</p>';
 const q=leadQ,d=q.data;
 if(q.err){
  const back=api.leads&&q.page>0?btn('leads-prev','Zur vorherigen Seite','filter'):'';
  return `<p role="alert" class="u7-off">${esc(q.err)}</p>`+back+(api.leads?btn('leads-retry','Erneut versuchen','filter'):'');
 }
 const list=!d?'<p role="status">Lead-Liste wird geladen …</p>':!d.items.length?`<p class="u7-off">${q.search?'Keine Treffer.':'Keine Leads gespeichert.'}</p>`:
  '<div class="rows">'+d.items.map((l,i)=>`<button type="button" class="line" data-a="lead" data-k="${i}"><div><strong>@${esc(l.handle)}</strong><small>${l.appliedAt?'beworben '+esc(berlin(new Date(l.appliedAt).toISOString())):'Bewerbungszeit unbekannt'}${l.gone?' · <b class="u7-gone">nicht mehr in Backstage</b>':''}</small></div>${ic('ChevronRight',18)}</button>`).join('')+'</div>';
 if(!d)return list;
 const prev=d.page>0?icon('leads-prev','ChevronLeft','Zurück','square'):'';
 const more=d.hasMore??((d.page+1)*d.pageSize<d.total);
 const next=more?icon('leads-next','ChevronRight','Weiter','square'):'';
 const pager=d.total==null?`<div class="pages">${prev}Seite ${fmt(d.page+1)} · Gesamtzahl unbekannt${next}</div>`:
  d.total>d.pageSize?`<div class="pages">${prev}${fmt(d.page*d.pageSize+1)}–${fmt(d.page*d.pageSize+d.items.length)} von ${fmt(d.total)}${next}</div>`:`<small class="why">${fmt(d.total)} Leads</small>`;
 const run=d.runKnown===false?'Letzter vollständiger Abgleich nicht lesbar.':d.fullAt?`Letzter vollständiger Abgleich ${esc(berlin(new Date(d.fullAt).toISOString()))}`:'Noch kein vollständiger Abgleich: „nicht mehr in Backstage“ ist noch nicht bestimmbar.';
 return list+pager+`<small class="why">${run}</small>`;
 }
 function leadsSheet(){
 return bar('Zur Überprüfung')+`<label class="search">${ic('Search')}<input id="leadfind" type="search" autocomplete="off" placeholder="Handle suchen" aria-label="Lead suchen" value="${esc(leadQ.search)}"></label><div id="u7-leadlist">${leadList()}</div>`;
 }
 function openLeads(){leadQ=leadQ&&leadQ.market===market?{...leadQ,data:null,err:null}:{market,search:'',page:0,data:null,err:null};show(leadsSheet(),'u7-leads');loadLeads()}
 async function loadLeads(){
 stopLeadRead();
 if(disposed||!dialog.open||dialog.className!=='u7-leads'||!leadQ||leadQ.market!==market)return;
 if(leadSearchInvalid(leadQ))return paintLeads();
 if(!api.leads){leadQ={...leadQ,err:'Lead-Liste ist noch nicht angebunden.',data:null};return paintLeads()}
 const my=leadToken,{search,page}=leadQ,m=market;
 leadCtl=typeof AbortController==='function'?new AbortController():null;
 leadLimit=setTimeout(()=>{
   if(my!==leadToken||m!==market)return;
   stopLeadRead();
   leadQ={...leadQ,data:null,err:'Die Lead-Liste hat nach '+QUERY_LIMIT_MS/1000+' Sekunden nicht geantwortet.'};
   paintLeads()
 },QUERY_LIMIT_MS);
 try{
   const r=await api.leads({market:m,search,page,signal:leadCtl?.signal});
   if(my!==leadToken||m!==market)return;
   if(page>0&&!r.items.length&&(r.total==null||page*r.pageSize>=r.total)){
     leadQ={...leadQ,page:0,data:null,err:null};return loadLeads()
   }
   leadQ={...leadQ,data:r,err:null}
 }
 catch(e){if(my!==leadToken||m!==market)return;leadQ={...leadQ,data:null,err:typeof e?.zoe==='string'?e.zoe:'Lead-Liste nicht lesbar.'}}
 finally{if(my===leadToken){clearTimeout(leadLimit);leadCtl=null}}
 paintLeads();
 }
 function paintLeads(){
 if(!dialog.open||dialog.className!=='u7-leads')return;
 const box=dialog.querySelector('#u7-leadlist');
 if(box)box.innerHTML=leadList();
 }
 function leadDetail(l){
 // Auch ein Teillauf aktualisiert lastSeen, aber nur ein Komplettlauf setzt fullAt.
 const run=leadQ?.data;
 const presence=run?.runKnown===false||!Number.isFinite(run?.fullAt)?'unbekannt (kein vollständiger Abgleich belegt)':
  !Number.isFinite(l.lastSeen)?'unbekannt (Zeitpunkt der letzten Sichtung fehlt)':
  l.lastSeen<run.fullAt?'nicht mehr in Backstage':
  l.lastSeen>run.fullAt?'nach dem letzten vollständigen Abgleich gesehen':'ja (letzter vollständiger Abgleich)';
 const d=t=>t?esc(berlin(new Date(t).toISOString())):'–';
 const yn=v=>v==null?'–':v?'ja':'nein';
 const rows=[['Beworben',d(l.appliedAt)],['Zuerst gesehen',d(l.firstSeen)],['Zuletzt gesehen',d(l.lastSeen)],['In Backstage',presence],['Der Agentur beigetreten',yn(l.joined)],['Beworben laut Backstage',yn(l.applied)],['Einladungsprüfung (Code)',l.inviteStatus==null?'–':esc(String(l.inviteStatus))]];
 return bar('@'+esc(l.handle))+`<div class="stats">${rows.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`+
  (TT.test(l.profileUrl||'')?`<a class="u7-act" href="${esc(l.profileUrl)}" target="_blank" rel="noopener noreferrer" title="Externe Seite (TikTok)">Profil öffnen · extern ${ic('ExternalLink',14)}</a>`:'<small>Kein gültiger Profil-Link.</small>')+
  btn('leads-back',ic('ChevronLeft',16)+'Zur Liste','restore');
 }
 async function openBell(){
   if(!result)return;
   if(view!=='today'&&!result.heute?.extras){
     const navigation=go('today'),request=token;
     await navigation;
     if(disposed||request!==token||view!=='today'||!result||dialog.open)return;
   }
   openBackstage('u7-notices');
 }
 function backstageSheet(kind){
   const X=result?.heute?.extras;
   const hint=X?.state==='ok'&&(bgFailed||X.data?.stale)?'<p class="u7-off">Letzter bekannter Stand · Daten nicht aktuell.</p>':'';
   return kind==='u7-notices'?noticesSheet(hint):abnormalSheet(hint);
 }
 function openBackstage(kind){
   const html=backstageSheet(kind);
   show(html,kind);
   backstageMarkup=html;
 }
 function paintBackstage(){
   if(!dialog.open||!['u7-notices','u7-abnormal'].includes(dialog.className))return;
   const html=backstageSheet(dialog.className);
   if(html===backstageMarkup)return;
   const y=dialog.scrollTop,focusClose=dialog.querySelector('[data-a="close"]:focus');
   dialog.innerHTML=backstageMarkup=html;
   if(focusClose)dialog.querySelector('[data-a="close"]')?.focus?.({preventScroll:true});
   dialog.scrollTop=y;
 }
 function noticesSheet(hint=''){
 const X=result?.heute?.extras,n=X?.state==='ok'?X.data?.notices:null;
 if(!X||(X.state==='ok'&&!X.data))return bar('Benachrichtigungen von Backstage')+'<p class="u7-off">Backstage-Daten nicht verfügbar.</p>';
 if(!n)return bar('Benachrichtigungen von Backstage')+hint+'<p class="u7-off">'+(X&&X.state!=='ok'?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Keine Benachrichtigungen im Backstage-Stand.')+'</p>';
 return bar('Benachrichtigungen von Backstage')+hint+`<p>${n.unread==null?'Ungelesen: –':fmt(n.unread)+' ungelesen'}${n.total!=null?' · '+fmt(n.total)+' gesamt':''} · Stand ${esc(bhm(X.data.at))}</p>`+
  (n.items.length?'<div class="rows">'+n.items.map(i=>`<div class="u7-notice"><strong>${esc(i.text)}</strong>${i.translated?(i.original?`<small>Original: ${esc(i.original)}</small>`:''):'<small class="why">nicht übersetzt</small>'}${i.linkText?`<small>${esc(i.linkText)}</small>`:''}<small>${i.at?esc(berlin(new Date(i.at).toISOString())):'Zeit unbekannt'}</small></div>`).join('')+'</div>':'<p class="u7-off">Keine Einträge im Stand.</p>')+
  '<small class="why">Feste deutsche Texte je Nachrichtentyp, sonst Original. Keine automatische Übersetzung.</small>';
 }
 function abnormalSheet(hint=''){
 const X=result?.heute?.extras,a=X?.state==='ok'?X.data?.abnormal:null;
 if(!X||X.state!=='ok'||!X.data)return bar('Achtung Creator')+'<p class="u7-off">'+(X&&X.state!=='ok'?xstate(X)+(X.reason?' · '+esc(X.reason):''):'Backstage-Daten nicht verfügbar.')+'</p>';
 if(!a)return bar('Achtung Creator')+hint+'<p class="u7-off">Nicht im Backstage-Stand.</p>';
 return bar('Achtung Creator')+hint+`<div class="stats">${[['Beziehung läuft ab',a.expiring],['Ungewöhnlicher Rückgang',a.decrease],['Publikum und Umsatz',a.audience]].map(([k,v])=>`<div><small>${k}</small><strong>${fmt(v)}</strong></div>`).join('')}</div><small class="why">Anzahlen laut Backstage, Stand ${esc(bhm(X.data.at))}. Details nur in Backstage.</small>`;
 }
 function push(){
 if(!api.readSlots||!api.saveSlots)return head()+'<p>Die Push-Planung ist noch nicht angebunden.</p>';
 return head()+`<div class="sub">Mittwoch bis Sonntag · lokale Zeit · Entwurf</div><div class="rows">${line('request','MessageSquareText','Zeiten anfragen','Erinnerung für Samstag kopieren')}${line('plan','CalendarClock','Plan für Yang','Aus eingetragenen Zeiten erstellen')}</div><h2>Rückmeldungen</h2><div class="rows">${result.items.map(p=>`<div data-id="${esc(p.id)}">${line('edit','Clock3','@'+esc(p.handle),esc(slotMap[p.id]?.join(' · ')||'Zeiten eintragen'))}</div>`).join('')}</div>`
 }
 const weekdays=['Mi','Do','Fr','Sa','So'];
 function edit(p){
 show(bar('@'+esc(p.handle))+'<p>Pro Tag eine Startzeit für die kommende Push-Woche.</p><form data-id="'+esc(p.id)+'">'+weekdays.map(d=>`<label class="slot">${d}<input aria-label="${d}" type="time" value="${esc(slotMap[p.id]?.find(s=>s.startsWith(d))?.slice(3)||'')}"></label>`).join('')+'<button class="primary" type="submit">Entwurf speichern</button></form>');
 }
 function textSheet(title,str){show(bar(title)+'<textarea readonly>'+esc(str)+'</textarea>'+btn('copy',ic('Copy',17)+'Text kopieren','primary'))}
 /* 2212: true, solange ein Abruf laeuft (Knopf zeigt das, kein zweiter manueller Abruf) */
 let busy=false,refreshQueued=false;
 /* Nr. 29: Eine hängende Abfrage endete erst mit dem Zeitlimit der Plattform. Nach QUERY_LIMIT_MS endet das Warten
    als gestörte Quelle (nie als leere Liste oder 0); api.query bekommt ein AbortSignal. Die Server-Action selbst
    läuft auf dem Server ggf. weiter, ihre späte Antwort wird verworfen. Kein automatischer Neuversuch. */
 const QUERY_LIMIT_MS=30000;let queryCtl=null;
 /* FEHLERABSCHLUSS-0559: Beobachter des Aktualisieren-Platzhalters (einmal je Montage) */
 let slotObs=null;
 /* KLICKSCHUTZ 25.12.: Neuzeichnen des Kopfs zwischen Drücken und Loslassen nimmt den Knopf kurz aus dem DOM,
    dann entsteht kein click. Solange ein Zeiger auf dem Platzhalter gedrückt ist, wird der Kopf erst danach gezeichnet. */
 let slotHeld=false,headerDue=false,slotPointer=null,slotLimit=0;
 const markBusy=on=>{const el=$('header .reload');if(el&&el.classList&&el.classList.toggle)el.classList.toggle('busy',on)};
 async function refresh(quiet=false){
 if(disposed)return;
 // Sortieren oder Aktualisieren vor Ablauf der Suchpause benutzt bereits den neuen Text.
 clearTimeout(throttle);
 refreshQueued=false;
 const now=++token;
 busy=true;markBusy(true);
 if(waitingForHints())paintSupporterHints();
 // Erstantwort bleibt aus. Nur Hilfe anzeigen, keinen zweiten Aufruf starten.
 let limitTimer=null,timeoutErr=null;/* Nr. 29: Zeitablauf dieser Runde, vor dem Abbruch festgehalten */
 const slow=result?null:setTimeout(()=>{
   if(!disposed&&token===now&&!result){
     /* FEHLERABSCHLUSS-0559: kein Neustart-Knopf, solange der erste Abruf läuft (sonst zwei Abrufe gleichzeitig).
        Scheitert der Abruf, zeigt der Fehlerweg "Erneut versuchen". */
     $('#body').innerHTML='<p role="status">Das Laden dauert länger. Der Abruf läuft weiter, die Ansicht erscheint von selbst.</p>';
   }
 },12000);
 try{
 // Der Server filtert die eigene LIVE-Liste vor der Seiteneinteilung.
 const source=view==='own'&&liveOnly?'today':view;
 const q=view==='today'?{view:source,market,search,order,only,support,offset,limit,dash:true}:{view:source,market,search,order,only,support,offset,limit};/* Update 7: dash nur für das Dashboard */
 // Nr. 29: ältere Abfrage (z. B. nach Ansichtswechsel) abbrechen, eigene Frist setzen
 queryCtl?.abort();const ctl=typeof AbortController==='function'?new AbortController():null;queryCtl=ctl;
 // Eine Frist für den ganzen Datenabruf dieser Runde (Abfrage und ggf. Push-Zeiten)
 // Codex-P2 (00): erst den Zeitablauf festhalten und limitP verwerfen, dann abbrechen. Reagiert api.query sofort
 // mit AbortError, bleibt trotzdem der Störungshinweis und keine Folgeabfrage (siehe catch).
 const limitP=new Promise((_,reject)=>{limitTimer=setTimeout(()=>{
   timeoutErr=Object.assign(new Error('query_timeout'),{timeout:true,zoe:'Keine Antwort nach '+QUERY_LIMIT_MS/1000+' Sekunden. Die Abfrage wurde abgebrochen, die Quelle gilt als gestört.'});
   reject(timeoutErr);ctl?.abort()},QUERY_LIMIT_MS)});
 limitP.catch(()=>{});
 const res=await Promise.race([api.query(q,ctl?{signal:ctl.signal}:undefined),limitP]);
 if(token!==now)return;
 if(res.total<=offset&&offset){offset=0;return refresh()}
 if(view==='push'&&api.readSlots){
 const slots=await Promise.race([Promise.all(res.items.map(async p=>[p.id,await api.readSlots(p.id)])),limitP]);/* Nr. 29: gleiche Frist */
 if(token!==now)return;slotMap=Object.fromEntries(slots)
 }
 const dialogId=dialog.open&&dialog.querySelector('[data-id]')?.dataset.id;
 const prior=dialogId&&result?.items.find(i=>i.id===dialogId);
 result=res;
 hiddenSnapshot=new WeakSet(); // Auch bei wiederverwendeten Objekten zählt die neue Lieferung.
 lastOk=Date.now();stale=false;bgFailed=false;/* Codex P2 (Abgleich 1.7): vor dem Profil-Neuaufbau */
 if(prior){
   const next=res.items.find(i=>i.id===dialogId);
   if(!next||['session','live','version','eligible','status','hidden','market','handle','own','videoKey','takeRoom','backstageRoomId'].some(k=>next[k]!==prior[k])){
     close();toast('LIVE oder Verfügbarkeit geändert. Bitte Profil neu öffnen.')
   }else if(dialog.className==='room-test-dialog'){
     if(!testURL(next)||next.backstageRoomId!==prior.backstageRoomId)close();
   }else if(dialog.querySelector('.bigperson')&&!api.demo){
     const restore=rememberFocus(),y=dialog.scrollTop;profile(next);dialog.scrollTop=y;restore?.()
   }
 }
 busy=false;paint(quiet);
 }catch(e){if(token!==now)return;busy=false;markBusy(false);
 // Nr. 29: nach einem Zeitablauf gilt immer der Störungshinweis, gleich welcher Fehler das Rennen gewonnen hat,
 // und keine vorgemerkte automatische Folgeabfrage gegen die gestörte Quelle
 if(timeoutErr){e=timeoutErr;refreshQueued=false}
 /* ZOE-Patch P6: misslungener Hintergrund-Refresh laesst den letzten Stand stehen und meldet es */
 if(quiet&&result){if(dialog.className==='room-test-dialog')close();bgFailed=true;
   /* Codex P2 (Abgleich 1.7): offenes Profil ohne veralteten LIVE-Link neu zeichnen */
   const oid=dialog.open&&dialog.querySelector('.bigperson')&&!api.demo&&dialog.querySelector('[data-id]')?.dataset.id;
   const op=oid&&result.items.find(i=>i.id===oid);if(op){const restore=rememberFocus(),y=dialog.scrollTop;profile(op);dialog.scrollTop=y;restore?.()}
   checkStale(true);return}
 // Bei ausstehender Erstantwort bleibt der geöffnete Listenweg auch im Fehlerfall erreichbar.
 if(waitingForHints())paintSupporterHints();
 else resetView();
 $('#body').innerHTML='<p>'+(typeof e?.zoe==='string'?esc(e.zoe):'Daten konnten nicht geladen werden.')+'</p>'+btn('retry','Erneut versuchen','primary')}/* ZOE-Patch P4 */
 finally{
   if(slow!==null)clearTimeout(slow);
   clearTimeout(limitTimer);
   // Nur die noch aktuelle Ansicht darf eine vorgemerkte Aktualisierung nachholen.
   if(!disposed&&token===now&&refreshQueued&&!pending)void refresh(true);
 }
 }
 // Die offenen Hinweise müssen denselben Stand wie die Glocke zeigen. Keine eigene Abfrage.
 // Browser serialisieren z. B. &#39; als Apostroph. Gleicher Inhalt behält den Tastaturfokus.
 const supporterMarkup=new WeakMap();
 function paintMarkings(){
   if(!dialog.open||dialog.className!=='u7-markings'||!result)return;
   const box=dialog.querySelector('[data-markings]'),status=dialog.querySelector('[data-markings-state]');
   if(!box||!status)return;
   const warning=stale?'Stand veraltet. Neuere Besuche und Geschenke können fehlen.':
     bgFailed?'Aktualisierung fehlgeschlagen. Letzter geladener Stand.':'';
   if(status.textContent!==warning)status.textContent=warning;
   const html=markingList(result);
   if(supporterMarkup.get(box)===html)return;
   const restore=rememberFocus();
   box.innerHTML=html;
   supporterMarkup.set(box,html);
   restore?.();
 }
 function waitingForHints(){return !result&&!api.demo&&dialog.open&&dialog.className==='u7-supporter'}
 function paintSupporterHints(){
   if(!dialog.open||dialog.className!=='u7-supporter'||(!result&&api.demo))return;
   const box=dialog.querySelector('[data-supporter-body]');
   if(!box)return;
   const elapsed=Math.max(0,Date.now()-lastOk);
   const html=!result?(busy?'<p role="status">Supporter-Hinweise werden geladen …</p>':
     '<p role="alert">Supporter-Hinweise konnten nicht geladen werden.</p>'+btn('retry','Erneut versuchen','primary'))+watchlistLink:
    api.demo?'<p>'+fmt(result.counts.watch)+(result.counts.watch===1?' freies LIVE-Profil':' freie LIVE-Profile')+' mit markierten Supportern in '+market+'.</p>'+btn('showwatch','Treffer ansehen','primary'):
    eulerStand(result.euler,stale||bgFailed,elapsed)+
    supporterPanel(result.alerts,market,liveUnavailable(),currentAlertState(elapsed),result.alertHistory,result.feedLastSuccessAt,staleCauses(),{
      settingsFresh:!stale&&!bgFailed&&(result.feedState==='stale'||result.feedState==='unreachable'),
      historyState:result.alertHistoryState,asOf:result.alertHistoryAt,elapsed
    });
   if(supporterMarkup.get(box)===html)return;
   const restore=rememberFocus();
   box.innerHTML=html;
   supporterMarkup.set(box,html);
   restore?.();
 }
 function paint(quiet){
 if(disposed||!result)return;
 const restore=quiet?rememberFocus():null;
 removeTiles();header();paintSupporterHints();paintMarkings();paintBackstage();
 const expanded=$('#notice details')?.open;
 $('#notice').innerHTML=(typeof result.notice==='string'?esc(result.notice):'')+(typeof result.noticeMore==='string'&&result.noticeMore?`<details class="more-notice"><summary>Diagnose anzeigen</summary>${esc(result.noticeMore)}</details>`:'');/* ZOE-Patch P3; B3: lange Diagnose einklappbar */
 if(expanded&&$('#notice details'))$('#notice details').open=true;
 /* ZOE-Patch P6: Alter des Stands sichtbar */
 $('#stale').innerHTML=stale||bgFailed?esc((stale?'Stand veraltet · '+staleCauses().join(' · ')+' · zuletzt ':'Aktualisierung fehlgeschlagen · Stand ')+hhmm(lastOk)+(stale?' · LIVE-Angaben unklar':'')):'';/* Paket 101 I2: Ursache im Kopf */
 shell.classList.toggle('stale',stale);
 const body=$('#body');
 if(view==='today'){const m=$('#u7-more');if(m)moreOpen=m.open;body.innerHTML=today()}/* Update 7: "Weitere" bleibt beim stillen Refresh offen */
 else if(view==='push')body.innerHTML=push();
 else{
 /* ZOE-Patch P5: still = Kopf, Supporter-Zaehler und Liste neu, Suchfeld unangetastet */
 if(!quiet||!$('#results')||!$('#top'))body.innerHTML=page();
 else{$('#top').innerHTML=top();const w=$('[data-a="watch"]');if(w)w.innerHTML=watchInner()}
 $('#results').innerHTML=listing();bindTiles()}
 restore?.();
 restoreListOrigin();
 }
 /* ZOE-Patch P6: Alter des letzten erfolgreichen Abrufs regelmaessig pruefen */
 function checkStale(force=false){
 if(disposed||!result)return;
 const s=Date.now()-lastOk>staleAfter;
 if(s!==stale||force){stale=s;if(s&&dialog.open&&dialog.querySelector('[data-id]'))close();paint(true)}
 else if(!s&&!bgFailed&&result.euler&&!api.demo){
   if(view==='today'&&todayRoom!==currentAlertState(Math.max(0,Date.now()-lastOk))?.roomWs)paint(true);
   else paintSupporterHints();
 }
 }
 const staleTimer=setInterval(()=>checkStale(),15000);
 function resetView(){
 removeTiles();close();result=null;undo=undefined;clearTimeout(notice);$('.toast').hidden=true;
 stale=false;bgFailed=false;$('#notice').innerHTML='';$('#stale').innerHTML='';shell.classList.remove('stale');
 $('#body').innerHTML='<p role="status">Daten werden geladen …</p>';header()
 }
 function go(v,watch=false,write=true){
 v=NO_MASTER(v);
 /* 00 (Codex-P2 B1): Ansichtswechsel beendet das automatische Bestaetigen */
 // Auch vor der ersten Antwort kann der Browser bereits die Ansicht wechseln.
 const waiting=!!autoTake&&v!==view;
 if(v!==view)stopAuto();
 if(v==='push'&&!api.demo){
   if(market!=='DE')return toast('Push-Zeiten sind nur für Deutschland verfügbar.');
   return window.location.assign('/portal/admin/planung');
 }
 if(v==='own'&&view!=='own')liveOnly=!api.demo;
 clearTimeout(throttle);view=v;address(write);offset=0;only=false;support='all';search='';month=false;order='diamonds';resetView();
 if(waiting)toast('Ansicht gewechselt. Automatische Bestätigung beendet.');
 if(watch){if(api.demo)only=true;else support='gift'}window.scrollTo(0,0);return refresh()}
 // Abbruch beendet das Warten, nicht die bereits gesendete Serveraktion.
 // Nur bis zur ursprünglichen Wartefrist vormerken. Danach entscheidet
 // bei erneutem Nutzerdruck die Datenbank unter dem Creator-Lock (0106).
 const laufendeZuordnungen=new Map();
 function zuordnungOffen(id){
   const now=Date.now();
   for(const [key,job] of laufendeZuordnungen){
     if(now-job.t0>=AUTO_MAX_MS_U715)laufendeZuordnungen.delete(key)
   }
   return laufendeZuordnungen.has(id)
 }
 function hinweisZuordnung(){
   close();toast('Zuordnung für dieses Profil bereits gesendet. Weitere Änderung nicht gespeichert. Bitte Status prüfen. Die Wartefrist beträgt insgesamt höchstens 25 Minuten.')
 }
 async function decide(p,state,reverse=false,confirm){
 if(pending||!p)return;
 if(zuordnungOffen(p.id))return hinweisZuordnung();
 /* ANZEIGE-0632: kein Bestaetigungsweg (auch keine automatische Wiederholung) ohne Freischaltung */
 if(state==='mine'&&mineGesperrt(p))return toast('Bestätigung noch nicht freigeschaltet.');
 stopAuto();/* Hotfix 7.1.5: jede neue Entscheidung beendet ein laufendes automatisches Bestaetigen */
 const gen=autoGen;
 if(stale||bgFailed)return toast('Stand veraltet. Bitte zuerst aktualisieren.');
 pending=true;
 try{
 /* ZOE 1.4: confirm nur aus dem Dialog "Ja, global aktivieren" (Server verlangt ihn) */
 /* B1 (Codex-P2 0731): jedes "mine" (Erstklick und Rückgängig) bindet sich an Raum und Sitzung des Profils; fehlt sie, lehnt der Server ab */
 const bind=state==='mine'?{expectRoom:p.takeRoom,expectSession:p.session}:{};
 const rc=await api.decide(confirm?{id:p.id,state,version:p.version,confirm}:{id:p.id,state,version:p.version,...bind});
 undo={id:p.id,version:rc.revision,previous:rc.previous,takeRoom:p.takeRoom,session:p.session,handle:p.handle,market:p.market,...(p.bestaetigung?{bestaetigung:p.bestaetigung}:{})};/* Codex-P2: Warten nach Rueckgaengig braucht den Handle */
 /* ZOE-1.1 U4: globales Aktivieren ohne Rückgängig-Knopf (Rückgängig wäre sonst nur persönliches Ausblenden) */
 const global=state==='active'&&p.status==='off'&&!p.hidden;
 close();await refresh();toast(reverse?'Änderung rückgängig gemacht':global?'Global wieder aktiv':({off:'Für dich ausgeblendet',mine:'Dir zugeordnet',active:p.hidden?'Wieder eingeblendet':'Wieder aktiv'})[state],!reverse&&!global);
 }catch(e){
 if(state==='mine'&&(e?.retry==='pruefung'||e?.retry==='platz')&&!confirm){if(gen!==autoGen)return;close();await refresh();pending=false;if(gen!==autoGen)return;return startAuto(p.id,p.version,p,e.retry)}
 close();await refresh();toast(typeof e?.zoe==='string'?e.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}/* ZOE-Patch P4 (toast escaped selbst) */
 finally{pending=false}
 }
 function startAuto(id,version,original,grund){
 stopAuto();
 if(nichtBestaetigbar(original))return;/* ANZEIGE-0632: keine automatische Wiederholung */
 const t0=Date.now(), target=market, job={id,version,t0,timer:0};
 autoTake=job;
 const current=()=>!disposed&&autoTake===job&&market===target;
 const showWait=(text,cancel=true)=>{
   const el=$('#take-status');
   el.hidden=false;
   el.innerHTML='<div class="sub"><strong>@'+esc(original.handle)+'</strong> · '+esc(text)+(cancel?' '+btn('cancel-take','Abbrechen','filter'):'')+'</div>';
 };
 /* 00 (Oberchat 23.12.): ehrlich, solange die Fristen nicht angepasst sind (Fenster heute 0 s) */
 const waiting='Prüfung angefordert. Noch nicht reserviert. Das kann mehr als 10 Minuten dauern. App offen lassen und in dieser Ansicht bleiben. Eine andere Entscheidung, ein Ansichts- oder Marktwechsel beendet das Warten.';
 const capacity='Warte auf einen freien Prüfplatz. Keine neue Prüfung angefordert und nichts reserviert. Diese Ansicht offen lassen. Die App versucht es alle 30 Sekunden, bis zu 25 Minuten insgesamt.';
 let blocked=grund==='platz';
 showWait(blocked?capacity:waiting);
 toast(blocked?'Warte auf einen freien Prüfplatz …':'Wird geprüft … Noch nicht reserviert.');
 const expired=()=>Date.now()-t0>=AUTO_MAX_MS_U715;
 const finish=msg=>{stopAuto();toast(msg)};
 const remaining=()=>Math.max(0,AUTO_MAX_MS_U715-(Date.now()-t0));
 const later=()=>{if(current())job.timer=setTimeout(step,Math.min(AUTO_GAP_MS_U715,remaining()))};
 const step=async()=>{
   if(!current())return;
   if(expired())return finish(blocked?'Kein Prüfplatz frei geworden. Nichts reserviert. Bitte erneut bestätigen.':'Prüfung kam nicht rechtzeitig. Bitte erneut bestätigen.');
   if(pending)return later();
   // Only the requested profile, independent of the current list, page and filters.
   // Eine verspätete Leseantwort darf niemals eine Entscheidung auslösen.
   // Die Server-Action kann weiterlaufen, daher bei Zeitablauf nicht automatisch erneut anfragen.
   const waitMs=Math.min(remaining(),QUERY_LIMIT_MS),end=Date.now()+waitMs;
   const elapsed=Symbol('elapsed');
   const readLimit=new Promise(resolve=>{
     job.cancelRead=()=>resolve(elapsed);
     job.timer=setTimeout(job.cancelRead,waitMs);
   });
   let page,failed=false;
   try{
     page=await Promise.race([api.query({view:'live',market:target,search:original.handle,order:'name',only:false,support:'all',offset:0,limit:48}),readLimit]);
   }catch{failed=true}
   if(!current())return;
   clearTimeout(job.timer);job.cancelRead=null;
   if(expired())return finish(blocked?'Kein Prüfplatz frei geworden. Nichts reserviert. Bitte erneut bestätigen.':'Prüfung kam nicht rechtzeitig. Bitte erneut bestätigen.');
   if(page===elapsed||Date.now()>=end)return finish('Profilabruf dauerte zu lange. Bitte erneut bestätigen.');
   if(failed){
     if(remaining()<=AUTO_GAP_MS_U715)return finish('Abruf fehlgeschlagen. Bitte erneut bestätigen.');
     showWait('Abruf fehlgeschlagen. Noch nicht reserviert. Neuer Versuch in 30 Sekunden.');return later()
   }
   if(pending||page.feedOK===false||page.sourceOK===false)return later();
   const p=page.items.find(i=>i.id===id&&i.market===target);
   /* 00 (Codex-P2 B1): nicht gelistet heisst Pruefung abgelaufen ODER von jemand anderem reserviert. Jeden
      zweiten Durchgang fragt der Server (zoeDecide prueft Version und Frische): reserviert -> Abbruch mit
      Grund, sonst weiter warten. Bestaetigt wird nur, wenn der Server die frische Pruefung belegt. */
   if(!p){job.misses=(job.misses||0)+1;if(job.misses%2){showWait(blocked?capacity:'Warte auf aktuelle LIVE- und Agenturprüfung. Noch nicht reserviert.');return later()}}
   else{
   /* ANZEIGE-0632 (Codex P2-2): neu geladenes Profil nicht freigeschaltet -> Wiederholung endet */
   if(nichtBestaetigbar(p))return finish('Bestätigung noch nicht freigeschaltet. Nichts bestätigt.');
   if(p.status!=='active'||p.hidden||p.own||p.live!==true||p.eligible!=='free')return finish('Nicht mehr verfügbar. Nichts bestätigt.');
   if(p.version!==version||p.takeRoom!==original.takeRoom||p.session!==original.session||p.handle!==original.handle)
     return finish('Status hat sich geändert. Nichts bestätigt, bitte neu entscheiden.');
   }
   if(expired())return finish('Wartezeit abgelaufen. Bitte Status prüfen.');
   // Die automatische Anfrage besitzt ihren eigenen Abbruch. Navigation und
   // neue Entscheidungen bleiben auch bei hängender Serverantwort möglich.
   showWait('Bestätigung wird geprüft. Abbrechen beendet nur das Warten. Die Anfrage kann noch abgeschlossen werden.');
   // Die Serveranfrage kann bereits geschrieben haben. Bei unklarem Ausgang
   // nie erneut senden. Späte Antworten dürfen weder UI noch Undo ändern.
   const uncertain='Wartezeit abgelaufen. Anfrage bereits gesendet. Bitte Status prüfen.';
   let cancelled=false;
   const limit=new Promise(resolve=>{
     job.cancelDecision=()=>{cancelled=true;resolve(elapsed)};
     job.timer=setTimeout(()=>resolve(elapsed),remaining());
   });
   let rc,err,failedDecision=false;
   try{
     const request=api.decide({id,state:'mine',version,expectRoom:original.takeRoom,expectSession:original.session});
     laufendeZuordnungen.set(id,job);
     rc=await Promise.race([Promise.resolve(request).finally(()=>{
       if(laufendeZuordnungen.get(id)===job)laufendeZuordnungen.delete(id)
     }),limit]);
   }catch(e){err=e;failedDecision=true}
   if(cancelled||!current())return;
   clearTimeout(job.timer);job.cancelDecision=null;
   pending=true;
   try{
     if(rc===elapsed||expired())return finish(uncertain);
     if(failedDecision){
       if(err?.retry==='pruefung'||err?.retry==='platz'){
         blocked=err.retry==='platz';showWait(blocked?capacity:waiting);later()
       }else{stopAuto();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Änderung nicht bestätigt. Bitte Status prüfen.')}
       return;
     }
     if(!rc)return finish('Antwort unklar. Bitte Status prüfen.');
     stopAuto();undo={id,version:rc.revision,previous:rc.previous,takeRoom:original.takeRoom,session:original.session,handle:original.handle,market:original.market};await refresh();toast('Dir zugeordnet',true);
   }finally{pending=false}
 };
 later();
 }
 function click(e){
 const b=e.target.closest('[data-a]');
 if(b&&autoTake?.cancelDecision){
   const action=b.dataset.a;
   if(action==='cancel-take'){
     stopAuto();return toast('Warten abgebrochen. Anfrage bereits gesendet. Bitte Status prüfen.')
   }
   if(action==='mine'&&b.closest('[data-id]')?.dataset.id===autoTake.id&&zuordnungOffen(autoTake.id)){
     close();return toast('Anfrage bereits gesendet. Bitte Antwort abwarten oder Warten abbrechen.')
   }
   if(['off','mine','active','undo','global-active','confirm-off'].includes(action)||
      (action.startsWith('market-')&&action!=='market-'+market)||(action.startsWith('go-')&&action!=='go-'+view)){
     stopAuto();toast('Warten beendet. Anfrage bereits gesendet. Bitte Status prüfen.')
   }
 }
 /* Hotfix 7.1.5 (Codex-P2): jede Entscheidung beendet ein automatisches Bestaetigen, auch waehrend eines Versuchs */
 if(b&&['off','mine','active','undo','global-active','confirm-off'].includes(b.dataset.a))stopAuto();
 if(!b||pending)return;
 const a=b.dataset.a,id=b.closest('[data-id]')?.dataset.id,p=result?.items.find(i=>i.id===id);
 if(a==='cancel-take'){stopAuto();return toast('Automatische Bestätigung abgebrochen.')}
 if(a==='retry'&&!result){if(busy)return;/* FEHLERABSCHLUSS-0559: nie parallel zum laufenden Abruf */
   if(waitingForHints())$('#body').innerHTML='<p role="status">Daten werden geladen …</p>';
   else resetView();
   return refresh()}
 if(a==='reload'){if(!busy)refresh(true);return}/* 2212: sofort aktualisieren */
 if(a.startsWith('go-'))return go(a.slice(3));
 if(a==='market-DE'||a==='market-FR'){
   if(market===a.slice(-2)&&chosenMarket===market)return;
   const stopped=!!autoTake&&market!==a.slice(-2);
   if(stopped)stopAuto();
   market=chosenMarket=a.slice(-2);
   if(!api.demo){try{window.sessionStorage.setItem('zoe:market',market)}catch{}}
   try{opts.onMarket?.(market)}catch{};
   const navigation=go(view);
   if(stopped)toast('Markt gewechselt. Automatische Bestätigung beendet.');
   return navigation
 }/* ZOE-1.1 U6 + 1.3: veraltete Anfragen verwirft token in refresh() */
 if((a==='profile'||a==='mine')&&p&&p.scoutUntil!=null&&Date.now()>=p.scoutUntil){close();refresh(true);return toast('Prüfung abgelaufen. Daten werden neu geladen.')}
 if(a==='profile'&&p&&(stale||bgFailed))return toast('Stand veraltet. Bitte zuerst aktualisieren.');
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
 if((a==='grid'||a==='list')&&result){
   layout=a;
   for(const control of root.querySelectorAll('.tools .switch [data-a]')){
     const selected=control.dataset.a===layout;
     control.classList.toggle('on',selected);
     control.setAttribute('aria-pressed',String(selected));
   }
   removeTiles();$('#results').innerHTML=listing();bindTiles();return
 }
 if(a==='own-now'||a==='own-all'){liveOnly=a==='own-now';offset=0}
 if(a==='watch'){if(api.demo){only=!only;offset=0}else{
   show(bar('Supporter · Markierungen und Filter')+supportSheet(result,only?'gift':support,''),'u7-markings');
   return paintMarkings()
 }}
 if(a.startsWith('sup-')){support=a.slice(4);only=false;offset=0;close()}
 if((a==='day'||a==='month')&&result){month=a==='month';$('#body').innerHTML=today();$('#body .switch [data-a="'+a+'"]')?.focus?.();return}
 /* Update 7: Dashboard-Aktionen (nur lesen, kein Versand) */
 if((a==='fokus-hide'||a==='fokus-restore')&&result?.heute){
   const h=result.heute,i=Number(b.dataset.i),t=h.focus?.[i],hide=a==='fokus-hide';
   if(!t||t.key!==b.dataset.k)return;
   const key=focusDayKey(h,t);
   if(key){
     try{if(hide)window.localStorage.setItem(key,'1');else window.localStorage.removeItem(key)}
     catch{return toast('Nicht geändert (Browser-Speicher gesperrt).')}
   }else if(hide)hiddenSnapshot.add(t);else hiddenSnapshot.delete(t);
   const m=$('#u7-more');if(m)moreOpen=m.open;
   $('#body').innerHTML=today();
   const target=$('#u7-fokus [data-i="'+i+'"]');
   const group=target?.closest?.('details');if(group)group.open=moreOpen=true;
   target?.focus?.();
   return toast(!hide?'Wieder eingeblendet.':key?'Für heute in diesem Browser ausgeblendet.':'Bis zur nächsten Aktualisierung ausgeblendet.')
 }
 if(a==='anreize'){root.querySelector('#u7-anreize')?.scrollIntoView?.({behavior:'smooth',block:'start'});return}
 if(a==='leads'&&result)return openLeads();
 if(a==='leads-retry'&&leadQ?.err&&api.leads){
   leadQ={...leadQ,data:null,err:null};paintLeads();return loadLeads()
 }
 if((a==='leads-prev'||a==='leads-next')&&leadQ){leadQ={...leadQ,page:Math.max(0,leadQ.page+(a==='leads-next'?1:-1)),data:null,err:null};paintLeads();return loadLeads()}
 if(a==='lead'&&leadQ?.data){const l=leadQ.data.items[Number(b.dataset.k)];if(l){dialog.innerHTML=leadDetail(l);dialog.scrollTop=0;dialog.querySelector('[data-a=leads-back]')?.focus?.()}return}
 if(a==='leads-back'&&leadQ){dialog.innerHTML=leadsSheet();dialog.querySelector('#leadfind')?.focus?.();return}
 if(a==='notices'&&result)return openBackstage('u7-notices');
 /* Hotfix 7.1.5: Kopf-Glocke oeffnet die Nachrichten (Daten aus dem Dashboard, sonst erst dorthin) */
 if(a==='bell')return openBell();
 if(a==='abnormal'&&result)return openBackstage('u7-abnormal');
 if(a==='clear')return go(view);
 if(a==='prev'||a==='next'){offset+=a==='next'?limit:-limit;window.scrollTo(0,0)}
 if(a==='help')return show(bar('Design-Test')+`<p>Alle Profile, Bilder und LIVE-Werte sind Beispiele. Entscheidungen bleiben in diesem Browser.</p><p>Rot deaktiviert, Grün ordnet dir ein Profil zu. Prüfe den Ausschluss unter Masterliste mit „Import testen“.</p><p>50.000 simulierte Profile einschließlich der eigenen Creator, auf DE und FR verteilt. Kein Versand und keine Verbindung zu TikTok.</p>`);
 if(a==='menu'||a==='more'){
 /* ZOE-1.1 U2/U5: Navigation und Rückwege */
 show(bar('Menü')+line('go-today','LayoutDashboard','Dashboard','')+line('go-live','Radar','LIVE-Scouting','')+line('go-mine','Bookmark','Meine Auswahl','')+line('go-own','UsersRound','Meine Creator','Lives und Profile')+(pushVisible()?line('go-push','CalendarClock','Push-Planung','Deutschland · Mittwoch bis Sonntag'):'')+line('go-hidden','Eye','Für mich ausgeblendet',fmt(result?.counts?.hidden)+' Profile')+line('go-off','UserRoundMinus','Deaktiviert','Globale Ausschlüsse')+links.map(linkLine).join('')+(api.demo?line('help','Info','Design-Test','Beispieldaten'):''));
 return}
 if(a==='alerts'&&api.demo&&!result)return;
 if(a==='alerts'){
   hintsFromCard=!!b.closest('#body');
   show(bar('Supporter-Hinweise')+'<div data-supporter-body></div>','u7-supporter');
   return paintSupporterHints()
 }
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
 if(navURL)window.addEventListener('popstate',()=>{
   if(disposed)return;
   if(routeView()!==view)go(routeView(),false,false);
 },{signal:bindings.signal});
 const listen=(name,fn)=>root.addEventListener(name,fn,{signal:bindings.signal});
 if(navURL){
   listen('click',rememberListOrigin);
   // Eigene Eingaben haben beim langsamen Erstabruf Vorrang. Beim Zurückgehen
   // aus dem Seitencache sind Dialog, Fokus und Position bereits vorhanden.
   const cancel=()=>{origin=null};
   for(const name of ['pointerdown','keydown','wheel','touchstart'])
     window.addEventListener(name,cancel,{passive:true,signal:bindings.signal});
   window.addEventListener('pageshow',e=>{
     if(e.persisted){cancel();try{window.sessionStorage.removeItem(returnKey)}catch{}}
   },{signal:bindings.signal});
 }
 listen('click',click);
 /* POSTFACHDESIGN-2224: Tastaturfokus mobil nie hinter der festen Fußleiste. Liegt das fokussierte Element (teilweise)
    unter der Leiste, um den fehlenden Betrag nach oben scrollen. Am Desktop ist die Leiste ausgeblendet (top 0). */
 listen('focusin',e=>{const t=e.target,bar=$('nav');if(!t||!t.getBoundingClientRect||!bar||!bar.getBoundingClientRect||t.closest&&t.closest('nav'))return;
   const top=bar.getBoundingClientRect().top,r=t.getBoundingClientRect();if(top>0&&top<innerHeight&&r.bottom>top&&window.scrollBy)window.scrollBy(0,r.bottom-top+8)});
 // Klickschutz: Drücken auf dem Aktualisieren-Platzhalter merken, nach dem Loslassen (nach click) nachzeichnen
 // Nur der drückende Zeiger gibt frei; höchstens 1,5 s Aufschub, auch bei Fokusverlust oder verborgenem Tab.
 const releaseSlot=()=>{clearTimeout(slotLimit);if(!slotHeld)return;slotHeld=false;slotPointer=null;if(headerDue){headerDue=false;setTimeout(()=>{if(!disposed)header()},0)}};
 if(root.addEventListener)root.addEventListener('pointerdown',e=>{if(slotHeld||!(e.target&&e.target.closest&&e.target.closest('[data-refresh-slot]')))return;slotHeld=true;slotPointer=e.pointerId;clearTimeout(slotLimit);slotLimit=setTimeout(releaseSlot,1500)},{capture:true,signal:bindings.signal});
 // Ohne Browserumgebung (Node-Tests) keine globalen Listener
 if(typeof window!=='undefined'&&window.addEventListener){
  for(const n of ['pointerup','pointercancel'])window.addEventListener(n,e=>{if(slotHeld&&(slotPointer===null||e.pointerId===slotPointer))releaseSlot()},{capture:true,signal:bindings.signal});
  window.addEventListener('blur',releaseSlot,{signal:bindings.signal});
 }
 if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseSlot()},{signal:bindings.signal});
 listen('input',e=>{if(e.target.id==='leadfind'&&leadQ){stopLeadRead();leadQ={...leadQ,search:e.target.value,page:0,data:null,err:null};paintLeads();clearTimeout(leadTimer);leadTimer=setTimeout(loadLeads,250);return}if(e.target.id==='find'){++token;search=e.target.value;offset=0;clearTimeout(throttle);throttle=setTimeout(()=>refresh(true),160)}});
 listen('change',e=>{if(e.target.tagName==='SELECT'){order=e.target.value;offset=0;refresh()}});
 listen('submit',async e=>{e.preventDefault();
 /* ZOE 1.4: globales Deaktivieren (eigene Admin-Aktion), Fehlertext vom Server anzeigen */
 if(e.target.dataset.global==='deactivate'){stopAuto();if(pending)return;const id=e.target.dataset.id;if(zuordnungOffen(id))return hinweisZuordnung();const p=result?.items.find(i=>i.id===id),reason=(e.target.querySelector('textarea')?.value||'').trim();if(!p||reason.length<3||reason.length>200){toast('Bitte eine Begründung mit 3 bis 200 Zeichen eingeben.');return}pending=true;try{await api.global({id:p.id,action:'deactivate',version:p.version,confirm:'GLOBAL:deactivate:'+p.id,reason});close();await refresh();toast('Global deaktiviert',false)}catch(err){close();await refresh();toast(typeof err?.zoe==='string'?err.zoe:'Nicht geändert. Bitte Status prüfen.')}finally{pending=false}return}
 const inputs=[...e.target.querySelectorAll('input')];try{await api.saveSlots(e.target.dataset.id,inputs.flatMap((f,i)=>f.value?[weekdays[i]+' '+f.value]:[]));close();await refresh();toast('Zeiten gespeichert')}catch{close();toast('Nicht gespeichert')}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)close()});
 // Eine spaete Antwort nicht durch jeden Timer oder Tabwechsel entwerten.
 const reload=()=>{
   if(disposed||pending)return;
   if(busy){refreshQueued=true;return}
   refresh(true)
 };/* ZOE-Patch P6: auch bei offenem Dialog/Suchfeld; Dialog bleibt offen */
 // Zeitstempel des Aktualisieren-Knopfs aus anderen Tabs sind keine neuen Fachdaten.
 const onStorage=e=>{if(!e.key?.startsWith('zoe.refresh.auto.v1.'))reload()};
 window.addEventListener('storage',onStorage);
 const unsubscribe=api.subscribe?.(reload);
 /* ZOE-1.5 M1: Menü und Kopf sofort, Daten folgen */
 header();$('#body').innerHTML='<p class="loading" role="status">Daten werden geladen …</p>';
 refresh();
 return {refresh:reload,destroy(){disposed=true;stopAuto();laufendeZuordnungen.clear();clearTimeout(slotLimit);slotObs?.disconnect();queryCtl?.abort();bindings.abort();removeTiles();++token;close();clearTimeout(notice);clearTimeout(throttle);clearTimeout(leadTimer);++leadToken;clearInterval(staleTimer);unsubscribe?.();window.removeEventListener('storage',onStorage);brandCtl.dispose();root.innerHTML='';window.dispatchEvent(new Event('zoe:refresh-slot'));}};
}
window.ZoeUI={mount};

/* Supporter 1.4 · Anzeige (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js
   in dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn).
   Regeln (lib/supporter/events.ts):
   - Geschenk nur angezeigt, wenn es dem Host mit stabiler ID zugeordnet ist.
   - Gast ohne ID / unbekannter Empfaenger: nur als Zahl "nicht zugeordnet".
   - Besuch (nur Eintritt belegt) getrennt vom Geschenk, Agentur nie aus Geschenken abgeleitet.
   - Wert nur als Katalogwert gekennzeichnet, sonst "kein belastbares Feld".
   - Supporter nur als Markierung (Label/Hash), nie mit Klarnamen. */
const supWhen=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' Uhr':'–'};
/* Hotfix 7.1.5: Hinweis auf eine Zeile gekuerzt */
/* Die Erfassung wird ausschließlich vom Status des Euler-Dienstes abgeleitet. */
const supWhy=rw=>rw==='blocked'?{k:'gesperrt',t:'Die Raumerfassung ist angehalten. Der Grund für die Sperre ist hier nicht ersichtlich.'}
 :rw==='stale'?{k:'veraltet',t:'Die letzte Meldung der Raumverbindung ist zu alt.'}
 :rw==='unreachable'||rw==='outside_window'?{k:'unvollständig',t:'Euler bestätigt derzeit keine vollständige Raumerfassung.'}
 :rw==='not_connected'?{k:'noch nicht verbunden',t:'Raumdaten über Euler, noch nicht verbunden.'}
 :{k:'unklar',t:'Der Status der Raumverbindung fehlt.'};
const supInactiveNote=rw=>'<small class="supnote">Erfassung '+esc(supWhy(rw).k)+' · '+esc(supWhy(rw).t)+' Keine bestätigte Null.</small>';
/* AGENTURBELEG (Oberchat 24.12.): Quelle benennen, keine aktuelle Mitgliedschaft behaupten */
const supKnown=k=>k==='team'?'im Teambestand':k==='master'?'Masterliste':'in unseren Listen nicht gefunden · nur Hinweis';
const supFilters={all:'Alle Profile',gift:'Mit Geschenk eines markierten Supporters',visit:'Mit Besuch eines markierten Supporters'};

// Supporter-Block im Creator-Profil
// Korrektur Nesip 20.12.2026: Supporter-Erfassung immer in ALLEN Raeumen, auch eigenen Creatorn.
// Eigene Creator bekommen denselben Block (ohne verbundenen Raum: "nur verbundene Raeume").
function supportBlock(p,sourceState,roomWs){
 const s=p.supporter;
 const head='<h3>Supporter</h3>'+(sourceState==='inactive'?supInactiveNote(roomWs):'');
 if(sourceState==='missing'||s?.state==='missing')return head+'<div class="support"><small>Daten fehlen · Ereignisquelle nicht lesbar. Das heißt nicht, dass niemand geschenkt hat.</small></div>';
 if(!s)return head+'<div class="support"><small>Keine markierten Ereignisse im Datenfenster.</small></div>';
 const gifts=(s.gifts||[]).map(g=>`<div class="supline" data-event="${esc(g.eventId)}"><strong>${esc(g.supporter)} → ${esc(g.recipient)}</strong><small>${esc(g.gift??'Geschenk (Name fehlt)')} · ${fmt(g.count)}× · ${supWhen(g.at)}${g.room?' · Raum '+esc(g.room):''}</small><small>Wert: ${g.value==null?'kein belastbares Feld':fmt(g.value)+' '+esc(g.unit)} · Quelle: ${esc(g.source)}</small></div>`).join('');
 const more=s.giftTotal>(s.gifts||[]).length?`<small>+${fmt(s.giftTotal-s.gifts.length)} ältere Geschenke (hier nicht angezeigt)</small>`:'';
 const u=s.unassigned||{},open=(u.guest||0);/* Weg A: unbekannt/ohne ID stehen unten als "im Raum geschenkt" */
 const inRoom=(s.inRoom||[]).length?`<h4>Im Raum geschenkt · Empfänger nicht belegt</h4>${s.inRoom.map(g=>`<div class="supline" data-event="${esc(g.eventId)}"><strong>${esc(g.supporter)} hat im Raum von ${esc(g.roomHandle)} geschenkt</strong><small>${esc(g.gift??'Geschenk (Name fehlt)')} · ${fmt(g.count)}× · ${supWhen(g.at)} · Raum ${esc(g.room)} · Empfänger nicht belegt</small><small>Quelle: ${esc(g.source)}</small></div>`).join('')}${s.inRoomTotal>s.inRoom.length?`<small>+${fmt(s.inRoomTotal-s.inRoom.length)} ältere</small>`:''}`:'';
 const unassigned=open?`<small class="supnote">${fmt(open)} Geschenk${open===1?'':'e'} markierter Supporter im Raum nicht zugeordnet (an Gäste). Nicht ${p.handle?'@'+esc(p.handle):'diesem Creator'} zugerechnet.</small>`:'';
 const visits=s.visitTotal?`<h4>Besuche (Eintritt, kein Geschenk)</h4>${(s.visits||[]).map(v=>`<div class="supline"><strong>${esc(v.supporter)}</strong><small>Eintritt am ${supWhen(v.at)}</small></div>`).join('')}${s.visitTotal>(s.visits||[]).length?`<small>+${fmt(s.visitTotal-s.visits.length)} weitere</small>`:''}`:'';
 return head+`<div class="support">${gifts?`<h4>Geschenke an diesen Creator · ${fmt(s.supporters)} Supporter</h4>${gifts}${more}`:'<small>Kein zugeordnetes Geschenk eines markierten Supporters.</small>'}${inRoom}${unassigned}${visits}<h4>Agentur</h4><small>${s.agency?'Agentur des Creators: '+esc(s.agency)+'.':'Agentur des Creators: ZOE Star Agency derzeit nicht nachgewiesen.'} Wird nie aus Geschenken abgeleitet.</small><small class="supnote">Ausgewertet ${supWhen(s.checkedAt)}</small></div>`;
}

// Dialog hinter der Schaltflaeche neben der Suche: Filter + Markierungen
// BESUCHE-1201: erfasste Eintritte je Markierung (neueste zuerst, hoechstens 20), eingeklappt
function visitDetails(m){
 const rows=m.visitHistory||[];
 if(!rows.length)return '';
 const size=rows.length<m.visits?fmt(rows.length)+' von '+fmt(m.visits):fmt(rows.length);
 return '<details class="suprec"><summary>Erfasste Eintritte ('+size+')</summary>'+
   rows.map(v=>'<small>'+esc(v.handle||'Host nicht belegt')+' · '+supWhen(v.at)+'</small>').join('')+
   '<small class="supnote">Der Eintritt belegt weder ein Geschenk noch die Aufenthaltsdauer.</small></details>';
}
// Die Auswertung enthält nur Ereignisse. Den Bestand zeigt die getrennte Watchlist.
const watchlistLink='<a class="supwatch" href="/portal/admin/scouting#supporter-watchlist" aria-describedby="supwatch-note">Meine Supporter-Liste öffnen</a><small class="supnote" id="supwatch-note">Öffnet die Scouting-Verwaltung</small>';
function supportSheet(res,current,html=markingList(res)){
 const opts=Object.entries(supFilters).map(([k,t])=>`<button data-a="sup-${k}" class="supopt ${current===k?'on':''}" aria-pressed="${current===k}">${esc(t)}</button>`).join('');
 return `<h3>Filter</h3><div class="supopts">${opts}</div>${watchlistLink}<div role="status" data-markings-state></div><div data-markings tabindex="-1">${html}</div>`;
}
function markingList(res){
 const marks=res.markings||[];
 // Ältere Antworten können für Raumgeschenke nur die Ereigniszahl enthalten.
 const giftSummary=r=>fmt(r.gifts)+(r.gifts===1?' Ereignis':' Ereignisse')+' · '+
   (Number.isSafeInteger(r.units)&&r.units>0?fmt(r.units)+(r.units===1?' Geschenk':' Geschenke'):'Stückzahl unbekannt');
 const list=res.supportState==='missing'?'<p>Daten fehlen · Ereignisquelle nicht lesbar.</p>':marks.length?marks.map(m=>`<div class="supline"><strong>${esc(m.supporter)}</strong>${m.agency?'<small>'+esc(m.agency)+'</small>':''}<small>Geschenke an ${fmt(m.creatorsWithGift)} Creator · ${fmt(m.gifts)} Ereignisse · ${fmt(m.visits)}× eingetreten${m.lastAt?' · zuletzt '+supWhen(m.lastAt):''}</small>${visitDetails(m)}${(m.inRooms||[]).length?`<details class="suprec"><summary>Im Raum geschenkt, Empfänger nicht belegt (${fmt(m.inRooms.length)})</summary>${m.inRooms.map(r=>`<small>im Raum von ${esc(r.handle)} · ${giftSummary(r)} · ${supWhen(r.lastAt)} · ${esc(supKnown(r.known))}</small>`).join('')}</details>`:''}${(m.recipients||[]).length?`<details class="suprec"><summary>Empfänger (${fmt(m.recipients.length)})</summary>${m.recipients.map(r=>`<small>${esc(r.handle)} · ${giftSummary(r)} · ${r.diamonds==null?'Wert unvollständig':fmt(r.diamonds)+' Katalogdiamanten'} · ${supWhen(r.lastAt)} · ${esc(supKnown(r.known))}</small>`).join('')}</details>`:''}</div>`).join(''):'<p>Keine Besuche oder Geschenke markierter Supporter in diesem Zeitraum erfasst.</p>';
 return `<h3>Besuche und Geschenke · ${res.supportDays===30?'30 Tage':'aktueller Ausschnitt'}</h3>${res.supportState==='inactive'?supInactiveNote(res.supportRoomWs):''}<small>Nur verbundene Räume, keine Vollständigkeit für fremde Räume. Gäste ohne ID werden nie dem Host zugerechnet.</small><div class="support">${list}</div>`;
}

// ── Glocke "Supporter-Hinweise" aus CODE_04 (Codex 1.4, 20.12.2026), unverändert übernommen ──
// esc, fmt und btn aus ui.js. Kein Netzwerkzugriff beim Öffnen.
function eulerExpired(data,row,elapsed){
 return row?.state==='ok'&&Number.isSafeInteger(row.success)&&row.success>0&&
   Number.isSafeInteger(data.asOf)&&row.success<=data.asOf&&data.asOf+elapsed-row.success>12*60000;
}
function eulerStand(data,old,elapsed){
 if(!Array.isArray(data?.markets)||!Number.isSafeInteger(data.asOf)||data.asOf<=0||data.asOf>8640000000000000)return '';
 const time=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
 const day=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'});
 const valid=t=>Number.isSafeInteger(t)&&t>0&&t<=data.asOf;
 const stamp=t=>(day.format(t)===day.format(data.asOf)?'':day.format(t)+' ')+time.format(t);
 const lines=['DE','FR'].map(m=>{
   const match=data.markets.filter(x=>x?.market===m);
   const row=match.length===1?match[0]:null;
   const okAt=valid(row?.success),errAt=valid(row?.issueAt);
   const stale=old||!Number.isFinite(elapsed)||elapsed<0||row?.state==='stale'||
     eulerExpired(data,row,elapsed);
   const ok=!stale&&!data.global&&row?.state==='ok'&&okAt;
   const issue=errAt&&row.issue==='room'?'Raum ohne Nachweis':
     errAt&&row.issue==='unconfirmed'?'Prüfung nicht bestätigt':'Störung';
   const status=old?'Stand veraltet':row?.state==='blocked'?'Gesperrt':data.global?'Beide Märkte betroffen':
     stale?'Stand veraltet':ok?'Erfolgreich':row?.state==='not_connected'?'Kein Bericht':
     row?.state==='unreachable'?'Unvollständig':'Stand unklar';
   const note=ok&&row.recovered&&errAt&&row.success>row.issueAt?
     issue+' um '+stamp(row.issueAt)+' · danach wieder erfolgreich':
     stale||data.global||!errAt?'':row.state==='blocked'&&row.issue==='halt'?'Halt gemeldet um '+stamp(row.issueAt):
     row.state==='unreachable'?issue+' um '+stamp(row.issueAt):'';
   return '<div class="sup-market"><strong>'+m+'</strong><div><b class="'+(ok?'sup-success':'sup-warning')+'">'+status+'</b>'+
     '<small>'+(okAt?'Letzter Erfolg '+stamp(row.success):'Kein bestätigter Erfolg')+'</small>'+
     (note?'<small>'+note+'</small>':'')+'</div></div>';
 }).join('');
 return '<section class="sup-euler" aria-label="Euler-Raumverbindung"><div><strong>Euler · Räume</strong>'+
   '<small>Stand '+day.format(data.asOf)+' '+time.format(data.asOf)+' · Berlin</small></div>'+lines+'</section>';
}

function supporterPanel(alerts, market, stale, st, history, feedAt, causes, info={}) {
  if (stale) {
    // Serverzeit des Abrufs plus die seit der Antwort verstrichene Zeit.
    const asOf=Number.isSafeInteger(info.asOf)&&info.asOf>0?info.asOf:Date.now();
    const cutoff=asOf+(info.elapsed||0)-86400000;
    const saved=st?.state==='aktiv'&&Array.isArray(history)?history.filter(a=>a?.handle&&Number.isFinite(a.at)&&a.at<=asOf&&a.at>=cutoff):[];
    const when=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const known=Number.isSafeInteger(feedAt)&&feedAt>0&&feedAt<=asOf;
    // Paket 101 I2: Ursache getrennt nennen (Feed älter als 11 Min., Browser ohne Abruf, Aktualisierung fehlgeschlagen)
    const why=Array.isArray(causes)&&causes.length?causes.join(' · '):'Ursache unbekannt';
    const setting=info.settingsFresh&&st?.state==='aktiv'?'Alarme eingeschaltet. ':'';
    const stand='<p><strong>Stand veraltet</strong> · '+esc(why)+'</p><p>'+setting+'Neue Alarme lassen sich derzeit nicht zuverlässig prüfen. Der LIVE-Status ist unklar.</p>'+
      '<p>Letzter erfolgreicher Scout-Feed · '+esc(market)+' · '+(known?esc(when.format(feedAt))+' Uhr Berliner Zeit':'Zeit unbekannt')+'</p>'+
      (info.historyState==='partial'?'<p>Weitere frühere Treffer können fehlen.</p>':'');
    if(info.historyState==='failed')return stand+'<p>Frühere Treffer sind derzeit nicht lesbar.</p>'+watchlistLink;
    if(!saved.length)return stand+watchlistLink;
    return stand+
      '<p>Frühere Treffer (24 Std.) · bis zu 20 · '+esc(market)+' · Berliner Zeit</p>'+
      '<p>Geschenke markierter Supporter an das jeweilige Host-Profil. Die Uhrzeit gehört zum damaligen Hinweis.</p>'+
      saved.map(a=>'<div class="history"><div style="overflow-wrap:anywhere"><strong>@'+esc(a.handle)+'</strong>'+
        '<small>'+(a.supporter?'Geschenk von '+esc(a.supporter):'Absender nicht verfügbar')+'</small></div><time>'+esc(when.format(a.at))+'</time></div>').join('')+watchlistLink;
  }
  if (st?.state === 'nicht_verbunden') return '<p>LIVE-Daten nicht lesbar. Das heißt nicht, dass niemand geschenkt hat.</p>'+watchlistLink;
  const active=st?.state==='aktiv';
  const status=active?'<p><strong>Alarme aktiv · '+esc(market)+'</strong></p>':'';
  // Ereignisse aus dem Sechs-Stunden-Fenster sind keine aktuellen LIVE-Empfehlungen.
  const gespeichert = [
    Number.isSafeInteger(st?.gifts)&&st.gifts>0?fmt(st.gifts)+(st.gifts===1?' abgeschlossenes Geschenk':' abgeschlossene Geschenke'):'',
    Number.isSafeInteger(st?.visits)&&st.visits>0?fmt(st.visits)+(st.visits===1?' Besuch':' Besuche'):''
  ].filter(Boolean).join(' · ');
  const lage = st?.roomWs === 'ok'
    ? '<small class="supnote">Erfasst in den letzten 6 Std. · '+fmt(st.gifts)+(st.gifts===1?' abgeschlossenes Geschenk':' abgeschlossene Geschenke')+' · '+fmt(st.visits)+(st.visits===1?' Besuch':' Besuche')+' · Raum verbunden</small>'
    : (st?.roomWs==='blocked'?supInactiveNote(st.roomWs)
    : '<p>Erfassung gestört. '+(st?.roomWs?esc(supWhy(st.roomWs).t):'Der Raumstatus fehlt.')+' Besuche und Geschenke können fehlen.</p>')+
      (gespeichert?'<p>Erfasst in den letzten 6 Std. · '+gespeichert+'</p>':'');
  if (st?.state==='nicht_scharf') return '<p>Supporter-Hinweise sind noch nicht freigegeben (nicht scharfgeschaltet). Erfasste Ereignisse stehen im Profil und unter „Supporter“ neben der Suche.</p>'+lage+watchlistLink;
  // Der Verlauf ist kein Freigabekriterium für bereits serverseitig bestätigte Hinweise.
  const luecke=active&&st.roomWs!=='ok';
  if (luecke && (!Array.isArray(alerts)||!alerts.length))
    return status+lage+watchlistLink;
  if (!Array.isArray(alerts)) return status+'<p>Hinweise können gerade nicht geladen werden.</p>'+lage+watchlistLink;
  if (!alerts.length) return status+(st?.roomWs==='ok'?'<p>Aktuell keine bestätigten Geschenke an geprüfte, freie LIVE-Profile in '+esc(market)+'.</p>':'')+lage+watchlistLink;
  const when = new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  const creators = new Set(alerts.map(a=>a.creatorId)).size;
  const rows = alerts.map(a=>{
    const recipient = esc('@'+a.handle);
    const path = /^[a-z0-9._]{1,23}[a-z0-9_]$/i.test(a.handle)
      ? '<a href="https://www.tiktok.com/@'+encodeURIComponent(a.handle)+'/live" target="_blank" rel="noopener noreferrer">'+recipient+'</a>' : recipient;
    return '<div class="history"><div style="overflow-wrap:anywhere"><strong>'+esc(a.supporter)+'</strong>'+path+
      '<small>'+fmt(a.count)+' × '+esc(a.giftName||'Geschenk')+'</small></div><time>'+esc(when.format(a.at))+'</time></div>';
  }).join('');
  const hinweis=luecke?'<p><strong>Erfassung unvollständig</strong> · Die folgenden Treffer sind bestätigt.</p>':'';
  return status+lage+hinweis+'<p>'+fmt(creators)+(creators===1?' freies LIVE-Profil':' freie LIVE-Profile')+' · '+esc(market)+' · Berliner Zeit</p>'+
    btn('showwatch','Treffer ansehen','primary')+'<p>Bestätigte Geschenke an die Hosts</p>'+rows+watchlistLink;
}

/* Meine Creator 1.4 (Aura, Agent 04, 20.12.2026). Wird von build.cjs nach ui.js in
   dasselbe Bundle gehaengt und nutzt dessen Helfer (esc, fmt, ic, btn, time, stone, avatar).
   - Alle laufenden eigenen LIVEs je Markt, Reihenfolge vom Server (Diamanten je LIVE absteigend).
   - Fehlender Wert = "–" mit Grund (p.notes), nie eine stille 0.
   - Listenzustand sichtbar: unvollstaendig deutlich, 0 nur bei bestaetigt leerer Liste.
   - Backstage-LIVE-Analyse: direkt in der autorisierten Teamliste und im Profil. */

// Kopfzeile ueber der Liste: Zustand der eigenen LIVE-Liste
function ownBanner(list,asOf){
 if(!list)return '';
 const cls={complete:'ok',incomplete:'warn',empty:'ok',unclear:'warn'}[list.state]||'warn';
 const head={complete:'Quelle vollständig',incomplete:'Quelle unvollständig',empty:'Niemand LIVE',unclear:'Stand unklar'}[list.state]||'Stand unklar';
 const count=list.total==null?fmt(list.shown)+' geladen, Gesamtzahl unbekannt':fmt(list.shown)+' von '+fmt(list.total);
 // B4 (AUFTEILUNG-2212): Zustand und Zahl stehen schon in der Kopfzeile; die Notiz nur zeigen, wenn sie etwas
 // hinzufuegt (Grund bei unklarem Stand, "bestaetigt" bei leerer Liste). Sonst stand dieselbe Zahl doppelt da.
 const extra=list.state==='unclear'||list.state==='empty'||!/\d+ von \d+/.test(list.note||'');
 return `<div class="ownlist ${cls}" role="status"><strong>${esc(head)} · ${count}${list.state==='complete'?' LIVE':list.state==='incomplete'?' geladen':''}${asOf?' · Stand\u00a0'+esc(asOf):''}</strong>${extra&&list.note?`<small>${esc(list.note)}</small>`:''}</div>`;
}

// Karten-Korrektur P2-1: gerundete Backstage-Diamanten nie als exakte Zahl ("ca. 1.200").
// short = Karte/Zeile: ohne Vorsatz, dort steht "gerundet" als eigene Zeile darunter (diaMark),
// damit .facts und .stat nicht breiter werden (Folgeauftrag P1). Je Stelle nur EINE Kennzeichnung (P6).
function diaVal(p,short=false){
 if(p.diamonds==null)return '–';
 return (p.diamondsRounded&&!short?'ca. ':'')+fmt(p.diamonds);
}
// Karten-Korrektur P2-2: Kennzeichnung berechnet/Teilwert (Profil-Unterzeile). Gerundet steht im
// Profil als "ca." mit Tooltip "gerundet".
function diaText(p){
 if(p.diamonds==null)return '';
 if(p.diamondsCalc&&!p.diamondsRounded)return p.diamondsPartial?'berechnet · Teilwert':'berechnet';
 return '';
}
// Folgeauftrag P1: eigenes Element statt <em> (".facts em" ist der 1-px-Trennstrich), ohne nowrap,
// steht unter dem Wert und traegt nichts zur Breite bei (CSS .dnote, contain:inline-size).
// Karte und Zeile: gerundet, berechnet oder Teilwert
function diaMark(p){
 const t=p.diamonds!=null&&p.diamondsRounded?'gerundet':diaText(p);
 return t?`<small class="dnote">${esc(t)}</small>`:'';
}
// Tooltip fuer Karte und Zeile: Messzeit, ohne neue Zeile
function diaTitle(p){
 return standText(p,'diamonds');
}
// Karten-Korrektur P1-2: Messzeit je Wert in Berliner Zeit (HH:MM). Wert aus der Raumzeile
// statt aus dem Team-Stand wird benannt. Ohne Wert kein Text.
// Komplettcheck 97 S7 / Codex out67: wie hhmm in ui.js Berliner Zeit, ab Tageswechsel mit Datum
function berlinHm(t){const d=new Date(t);if(!Number.isFinite(d.getTime()))return 'unbekannt';const tag=x=>new Date(x).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'});const hm=d.toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});return tag(d)===tag(Date.now())?hm:d.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'})+' '+hm}
function standText(p,key){
 const s=p&&p.stand&&p.stand[key];
 if(!s)return '';
 const hm=Number.isFinite(s.at)?berlinHm(s.at):'unbekannt';
 if(s.src==='start')return 'aus Startzeit berechnet';
 // P1-1: Feldwert aus einer aelteren Messzeile als der juengsten des Raums
 return (s.src==='room'?'aus Raummeldung, ':'')+(s.older?'älterer Wert, ':'')+(s.src==='room'?'Stand ':'Stand ')+hm;
}

// Ein Wert mit Grund, wenn er fehlt oder eingeschraenkt ist
function ownCell(label,value,note){
 return `<div class="owncell"><small>${esc(label)}</small><strong>${value}</strong>${note?`<span class="ownnote">${esc(note)}</span>`:''}</div>`;
}

function ownRow(p,room,url){
 const n=p.notes||{};
 return `<div class="ownrow" data-id="${esc(p.id)}"><button class="person" data-a="profile"><span class="avatar"><span class="portrait placeholder">${esc(String(p.handle).slice(0,2).toUpperCase())}</span></span><div><strong>@${esc(p.handle)}</strong><small>${p.live?'<i class="red"></i>LIVE':p.live===null?'LIVE unklar':'nicht LIVE'}</small></div></button>
 <div class="owncells">${ownCell('Diamanten',(p.diamondsRounded&&p.diamonds!=null?'<span title="gerundet">':'<span>')+stone()+diaVal(p)+'</span>'+(n.diamonds||!diaText(p)?'':diaMark(p))/* Karten-Korrektur: Grund vom Server nennt "berechnet" schon */,n.diamonds)}${ownCell(p.measuredDuration?'Dauer bei Messung':'Dauer',time(p.minutes),n.minutes)}${ownCell('Zuschauer',fmt(p.eyes),n.eyes||(p.eyes==null?'nicht geliefert':''))}${ownCell('Zuschauer gesamt',fmt(p.views),n.views||(p.views==null?'nicht geliefert':''))}</div>
 ${url?`<div class="room-actions">${liveLink(url,p.handle)}</div>`:''}</div>`; /* Update 3 (Nesip 20.12.): keine Wiedergabe eigener LIVEs in ZOE, nur externer TikTok-Link */
}

})();
