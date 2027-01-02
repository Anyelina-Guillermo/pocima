/* Pócima — iconos coloridos exactos del espacio de Muse.
   Copia fiel de client/src/icons.tsx (mismos trazos, rellenos y paleta):
   trazo ciruela #4a2436, grosor 1.7, viewBox 0 0 24 24, extremos redondos.
   Uso en la PWA (script clásico):
     <script src="pocima-icons.js"></script>
     el.innerHTML = PocimaIcons.icon("caldero", 24);
     el.innerHTML = PocimaIcons.categoryIcon("Comida", "expense", 20);
     el.innerHTML = PocimaIcons.accountIcon("credit", "Qik crédito", "DOP", 26);
     el.innerHTML = PocimaIcons.movementIcon("expense", 24);
   También funciona como módulo CommonJS (require) si hace falta. */
(function (root) {
  "use strict";
  var INK = "#4a2436";
  var PALETTE = {"INK": "#4a2436", "MINT": "#8fe3bb", "MINT_D": "#2fae7d", "PINK": "#f6c6d8", "PINK_D": "#e58bb1", "GOLD": "#f7c948", "GOLD_D": "#d99a06", "CREAM": "#fff6e8", "LILAC": "#cdb4f6", "SKY": "#a8dadc"};
  var INNER = {
    "caldero": "<path d=\"M5 10h14c0 4.4-2.8 7.5-7 7.5S5 14.4 5 10Z\" fill=\"#cdb4f6\" /><ellipse cx=\"12\" cy=\"10\" rx=\"7\" ry=\"1.8\" fill=\"#8fe3bb\" /><circle cx=\"9.5\" cy=\"9.6\" r=\"1\" fill=\"#fff6e8\" stroke=\"none\" /><circle cx=\"13.5\" cy=\"9.3\" r=\"1.3\" fill=\"#fff6e8\" stroke=\"none\" /><path d=\"M8 17.8 7 20M16 17.8 17 20\" /><path d=\"M12 3.2l.7 1.8 1.8.7-1.8.7L12 8.2l-.7-1.8-1.8-.7 1.8-.7Z\" fill=\"#f7c948\" /><circle cx=\"18.6\" cy=\"5\" r=\".9\" fill=\"#e58bb1\" stroke=\"none\" /><circle cx=\"5.4\" cy=\"5.6\" r=\".9\" fill=\"#2fae7d\" stroke=\"none\" />",
    "cofres": "<path d=\"M4 10a8 5.5 0 0 1 16 0v1H4Z\" fill=\"#f6c6d8\" /><path d=\"M4 11h16v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z\" fill=\"#fff6e8\" /><path d=\"M4 14.5h16\" /><rect x=\"10.2\" y=\"10.5\" width=\"3.6\" height=\"4.4\" rx=\"1\" fill=\"#f7c948\" /><circle cx=\"12\" cy=\"12.4\" r=\".8\" fill=\"#4a2436\" stroke=\"none\" /><path d=\"M12 13v.8\" />",
    "libro": "<path d=\"M12 6.5C10.3 4.9 7.6 4.3 4.5 4.8v13c3.1-.5 5.8.1 7.5 1.7 1.7-1.6 4.4-2.2 7.5-1.7v-13c-3.1-.5-5.8.1-7.5 1.7Z\" fill=\"#fff6e8\" /><path d=\"M12 6.5v13\" /><path d=\"M7 8.5c1.2-.2 2.3 0 3.2.5M7 11.5c1.2-.2 2.3 0 3.2.5M13.8 9c.9-.5 2-.7 3.2-.5M13.8 12c.9-.5 2-.7 3.2-.5\" stroke=\"#2fae7d\" /><path d=\"M4.5 4.8C7.6 4.3 10.3 4.9 12 6.5c1.7-1.6 4.4-2.2 7.5-1.7\" stroke=\"#e58bb1\" />",
    "mapa": "<path d=\"M8.5 4 3.5 6v14l5-2 7 2 5-2V4l-5 2-7-2Z\" fill=\"#fff6e8\" /><path d=\"M8.5 4v14M15.5 6v14\" stroke=\"#a8dadc\" /><path d=\"M6 16.5c2.5-1 2-4 4.5-4.5S14 9 15.8 7.6\" stroke=\"#e58bb1\" stroke-dasharray=\"2.2 2\" /><path d=\"M16.8 3.6a2.6 2.6 0 0 1 2.6 2.6c0 1.9-2.6 4.3-2.6 4.3s-2.6-2.4-2.6-4.3a2.6 2.6 0 0 1 2.6-2.6Z\" fill=\"#f6c6d8\" /><circle cx=\"16.8\" cy=\"6.2\" r=\"1\" fill=\"#fff6e8\" /><circle cx=\"6\" cy=\"16.5\" r=\"1.1\" fill=\"#8fe3bb\" />",
    "tesoro": "<path d=\"M7 4h10l3.5 5L12 20 3.5 9Z\" fill=\"#a8dadc\" /><path d=\"M3.5 9h17M7 4l3 5 2 11M17 4l-3 5-2 11M10 9h4\" stroke=\"#4a2436\" stroke-width=\"1.2\" /><path d=\"M9.5 6.2 12 4l2.5 2.2\" fill=\"#fff6e8\" stroke=\"none\" opacity=\".7\" /><circle cx=\"19.4\" cy=\"17.6\" r=\"2.6\" fill=\"#f7c948\" /><path d=\"M19.4 16.2v2.8M18.4 17h2\" stroke=\"#d99a06\" stroke-width=\"1.3\" /><circle cx=\"4.6\" cy=\"18.4\" r=\"2\" fill=\"#f7c948\" />",
    "hechizo-lector": "<path d=\"M6 3.5h8L18.5 8v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V5A1.5 1.5 0 0 1 6 3.5Z\" fill=\"#fff6e8\" /><path d=\"M14 3.5V8h4.5\" fill=\"#f6c6d8\" /><path d=\"M7.5 13.5h6M7.5 16.8h4.5\" stroke=\"#2fae7d\" /><path d=\"M13.8 18.6 19.6 12.8\" stroke=\"#d99a06\" stroke-width=\"2.4\" /><path d=\"M20.2 8.6l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6Z\" fill=\"#f7c948\" /><circle cx=\"16.4\" cy=\"9.4\" r=\".8\" fill=\"#e58bb1\" stroke=\"none\" />",
    "pocion": "<path d=\"M10 3h4M10.6 3v4.2c-2.6 1-4.1 3-4.1 5.6a5.5 5.5 0 1 0 11 0c0-2.6-1.5-4.6-4.1-5.6V3\" fill=\"#fff6e8\" /><path d=\"M7.4 13.2c1.6-1 3-.9 4.6 0s3 .9 4.6 0c.6 3.4-1.7 6.3-4.6 6.3s-5.2-2.9-4.6-6.3Z\" fill=\"#8fe3bb\" /><circle cx=\"10.2\" cy=\"15.6\" r=\"1\" fill=\"#fff6e8\" stroke=\"none\" /><circle cx=\"13.8\" cy=\"17.4\" r=\".8\" fill=\"#fff6e8\" stroke=\"none\" /><path d=\"M12 8.6c.9.8 1.4 1.5 1.4 2.2a1.4 1.4 0 1 1-2.8 0c0-.7.5-1.4 1.4-2.2Z\" fill=\"#f6c6d8\" /><rect x=\"9.4\" y=\"2.2\" width=\"5.2\" height=\"1.8\" rx=\".9\" fill=\"#f7c948\" />",
    "dragon": "<path d=\"M7.5 5.5C5.8 4 4 4 2.8 5c1.2.6 1.8 1.6 1.9 2.9\" fill=\"#8fe3bb\" /><path d=\"M16.5 5.5c1.7-1.5 3.5-1.5 4.7-.5-1.2.6-1.8 1.6-1.9 2.9\" fill=\"#8fe3bb\" /><path d=\"M12 4.5c3.9 0 6.5 2.7 6.5 6.4 0 4.2-3 7.6-6.5 7.6s-6.5-3.4-6.5-7.6c0-3.7 2.6-6.4 6.5-6.4Z\" fill=\"#8fe3bb\" /><path d=\"M8.6 5.2 7.8 2.8M15.4 5.2l.8-2.4\" stroke=\"#d99a06\" stroke-width=\"2\" /><ellipse cx=\"12\" cy=\"15.6\" rx=\"3.4\" ry=\"2.6\" fill=\"#fff6e8\" /><circle cx=\"9.3\" cy=\"10.6\" r=\"1.15\" fill=\"#4a2436\" stroke=\"none\" /><circle cx=\"14.7\" cy=\"10.6\" r=\"1.15\" fill=\"#4a2436\" stroke=\"none\" /><circle cx=\"9.7\" cy=\"10.2\" r=\".4\" fill=\"#fff\" stroke=\"none\" /><circle cx=\"15.1\" cy=\"10.2\" r=\".4\" fill=\"#fff\" stroke=\"none\" /><circle cx=\"10.6\" cy=\"14.8\" r=\".55\" fill=\"#e58bb1\" stroke=\"none\" /><circle cx=\"13.4\" cy=\"14.8\" r=\".55\" fill=\"#e58bb1\" stroke=\"none\" /><path d=\"M10.8 16.6c.7.6 1.7.6 2.4 0\" /><circle cx=\"7.2\" cy=\"13.4\" r=\"1.1\" fill=\"#f6c6d8\" stroke=\"none\" opacity=\".8\" /><circle cx=\"16.8\" cy=\"13.4\" r=\"1.1\" fill=\"#f6c6d8\" stroke=\"none\" opacity=\".8\" /><path d=\"M12 19.8l-.9 1.7h1.8Z\" fill=\"#f7c948\" />",
    "gasto": "<circle cx=\"9.5\" cy=\"14.5\" r=\"6\" fill=\"#f6c6d8\" /><path d=\"M7 14.5h5\" stroke-width=\"2.2\" /><path d=\"M13.5 10.5 20 4M15.2 4H20v4.8\" stroke=\"#e58bb1\" stroke-width=\"2.1\" />",
    "ingreso": "<circle cx=\"9.5\" cy=\"14.5\" r=\"6\" fill=\"#8fe3bb\" /><path d=\"M9.5 12v5M7 14.5h5\" stroke-width=\"2\" /><path d=\"M20.2 3.8 13.8 10.2M18.6 10.2h-4.8V5.4\" stroke=\"#2fae7d\" stroke-width=\"2.1\" />",
    "mover": "<path d=\"M4 8h13M13.5 4.5 17 8l-3.5 3.5\" stroke=\"#2fae7d\" stroke-width=\"2\" /><path d=\"M20 16H7M10.5 12.5 7 16l3.5 3.5\" stroke=\"#e58bb1\" stroke-width=\"2\" />",
    "efectivo": "<rect x=\"2.5\" y=\"7\" width=\"19\" height=\"11\" rx=\"2\" fill=\"#8fe3bb\" transform=\"rotate(-4 12 12.5)\" /><circle cx=\"12\" cy=\"12.5\" r=\"3\" fill=\"#fff6e8\" /><path d=\"M12 10.8v3.4M10.9 11.6h2.2M10.9 13.4h2.2\" stroke=\"#2fae7d\" stroke-width=\"1.3\" /><circle cx=\"5.6\" cy=\"10\" r=\".9\" fill=\"#fff6e8\" stroke=\"none\" /><circle cx=\"18.4\" cy=\"15\" r=\".9\" fill=\"#fff6e8\" stroke=\"none\" />",
    "banco": "<path d=\"M3 9.5 12 4l9 5.5Z\" fill=\"#f7c948\" /><circle cx=\"12\" cy=\"7.6\" r=\"1.1\" fill=\"#fff6e8\" /><path d=\"M5.5 12v6M9.8 12v6M14.2 12v6M18.5 12v6\" stroke-width=\"2.2\" /><path d=\"M3.5 20.5h17\" stroke-width=\"2.2\" />",
    "tarjeta": "<rect x=\"2.5\" y=\"5.5\" width=\"19\" height=\"13\" rx=\"2.5\" fill=\"#f6c6d8\" /><path d=\"M2.5 9.5h19\" stroke-width=\"2.4\" /><rect x=\"5.5\" y=\"13\" width=\"4.5\" height=\"2.6\" rx=\".8\" fill=\"#f7c948\" /><path d=\"M14 14.3h4.5\" />",
    "dolar": "<circle cx=\"12\" cy=\"12\" r=\"8.5\" fill=\"#f7c948\" /><circle cx=\"12\" cy=\"12\" r=\"6.4\" stroke=\"#d99a06\" stroke-width=\"1.2\" /><path d=\"M12 7.2v9.6M14.6 9.4c-.6-.8-1.5-1.2-2.6-1.2-1.5 0-2.6.8-2.6 1.9 0 2.6 5.3 1.4 5.3 3.9 0 1.1-1.2 1.9-2.7 1.9-1.1 0-2-.5-2.6-1.3\" stroke-width=\"1.6\" />",
    "compartida": "<circle cx=\"8.5\" cy=\"8\" r=\"3.2\" fill=\"#f6c6d8\" /><path d=\"M3 20c.6-3.2 2.7-4.8 5.5-4.8S13.4 16.8 14 20\" fill=\"#f6c6d8\" /><circle cx=\"16.8\" cy=\"9\" r=\"2.7\" fill=\"#a8dadc\" /><path d=\"M15.6 15.4c2.7-.2 4.8 1.4 5.4 4.6h-4.6\" fill=\"#a8dadc\" /><path d=\"M12 12.6c.5-.7 1.9-.7 2.4 0 .4.6.1 1.4-1.2 2.2-1.3-.8-1.6-1.6-1.2-2.2Z\" fill=\"#e58bb1\" stroke=\"none\" />",
    "inversion": "<path d=\"M4 4v15a1.5 1.5 0 0 0 1.5 1.5H20\" /><path d=\"M7 16.5 11 11l3 2.5L18.5 7\" stroke=\"#2fae7d\" stroke-width=\"2.2\" /><path d=\"M15 7h3.5v3.5\" stroke=\"#2fae7d\" stroke-width=\"2.2\" /><circle cx=\"11\" cy=\"11\" r=\"1.4\" fill=\"#f7c948\" /><path d=\"M7 19.5v-2M11 19.5v-4M15 19.5v-3\" stroke=\"#e58bb1\" stroke-width=\"2.4\" />",
    "cooperativa": "<circle cx=\"12\" cy=\"12\" r=\"9\" fill=\"#fff6e8\" stroke-dasharray=\"3 2.4\" stroke=\"#2fae7d\" /><circle cx=\"12\" cy=\"9.6\" r=\"2.6\" fill=\"#f7c948\" /><path d=\"M7.6 17.4c.7-2.4 2.4-3.6 4.4-3.6s3.7 1.2 4.4 3.6\" fill=\"#f7c948\" /><circle cx=\"6.4\" cy=\"11.4\" r=\"1.7\" fill=\"#f6c6d8\" /><circle cx=\"17.6\" cy=\"11.4\" r=\"1.7\" fill=\"#a8dadc\" />",
    "garantia": "<path d=\"M12 3.5 19 6v6c0 4.4-3 7.4-7 8.5C8 19.4 5 16.4 5 12V6Z\" fill=\"#a8dadc\" /><rect x=\"9\" y=\"11\" width=\"6\" height=\"5\" rx=\"1.2\" fill=\"#f7c948\" /><path d=\"M10.4 11V9.6a1.6 1.6 0 0 1 3.2 0V11\" /><circle cx=\"12\" cy=\"13.4\" r=\".9\" fill=\"#4a2436\" stroke=\"none\" />",
    "recurrente": "<rect x=\"3.5\" y=\"5.5\" width=\"17\" height=\"15\" rx=\"2.5\" fill=\"#fff6e8\" /><path d=\"M3.5 10h17\" fill=\"#f6c6d8\" /><path d=\"M8 3.5v4M16 3.5v4\" stroke-width=\"2.2\" /><path d=\"M8.6 16.8a3.6 3.6 0 0 1 6-2.6M15.4 13.6a3.6 3.6 0 0 1-6 2.6\" stroke=\"#2fae7d\" stroke-width=\"1.8\" /><path d=\"M14.8 11.6v2.6h-2.6M9.2 18.8v-2.6h2.6\" stroke=\"#2fae7d\" stroke-width=\"1.8\" />",
    "categoria": "<path d=\"M4 4h7.5L20 12.5a2 2 0 0 1 0 2.8l-4.7 4.7a2 2 0 0 1-2.8 0L4 11.5Z\" fill=\"#f6c6d8\" /><circle cx=\"8\" cy=\"8\" r=\"1.6\" fill=\"#fff6e8\" /><path d=\"M12.5 12.5l3 3\" stroke=\"#e58bb1\" />",
    "prestamo": "<circle cx=\"12\" cy=\"7\" r=\"4.2\" fill=\"#f7c948\" /><path d=\"M12 5v4M10.7 5.9h2.6M10.7 8.1h2.6\" stroke=\"#d99a06\" stroke-width=\"1.3\" /><path d=\"M3 17.5c2.8.4 4.6-.3 6.4-1.7 1-.8 2.4-.8 3.4 0l1.6 1.3c.8.6 1.9.7 2.8.2l2.3-1.3c.9-.5 2 .2 1.9 1.2-.1 1.6-1.4 2.8-3.1 3.3H7.6c-1.9 0-3.6-1-4.6-3Z\" fill=\"#f6c6d8\" />",
    "meta": "<circle cx=\"10.5\" cy=\"13.5\" r=\"7\" fill=\"#fff6e8\" /><circle cx=\"10.5\" cy=\"13.5\" r=\"4.4\" fill=\"#f6c6d8\" /><circle cx=\"10.5\" cy=\"13.5\" r=\"1.9\" fill=\"#f7c948\" /><path d=\"M10.5 13.5 19 5\" stroke-width=\"2\" /><path d=\"M15.5 4.5H20V9\" stroke=\"#2fae7d\" stroke-width=\"2\" />",
    "editar": "<path d=\"M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-3.8 1L5.2 15.2Z\" fill=\"#f7c948\" /><path d=\"M13.8 6.2l3 3M5.2 15.2 8 18\" />",
    "eliminar": "<path d=\"M4.5 6.5h15M9.5 6V4.5A1.5 1.5 0 0 1 11 3h2a1.5 1.5 0 0 1 1.5 1.5V6\" /><path d=\"M6 6.5 7 19a2 2 0 0 0 2 1.8h6a2 2 0 0 0 2-1.8l1-12.5\" fill=\"#f6c6d8\" /><path d=\"M10 10.5v6M14 10.5v6\" stroke=\"#e58bb1\" />",
    "buscar": "<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\" fill=\"#a8dadc\" fill-opacity=\".55\" /><path d=\"M15.3 15.3 20.5 20.5\" stroke-width=\"2.4\" /><path d=\"M8 8.2a3.4 3.4 0 0 1 2.2-1.4\" stroke=\"#fff\" stroke-width=\"2\" />",
    "filtrar": "<path d=\"M4 5h16l-6.2 7.2V19l-3.6 1.8v-8.6Z\" fill=\"#cdb4f6\" />",
    "anadir": "<path d=\"M12 5v14M5 12h14\" stroke-width=\"2.4\" />",
    "cerrar": "<path d=\"M6 6l12 12M18 6 6 18\" stroke-width=\"2.2\" />",
    "confirmado": "<circle cx=\"12\" cy=\"12\" r=\"8.5\" fill=\"#8fe3bb\" /><path d=\"M8.2 12.4 11 15l5-5.6\" stroke-width=\"2.2\" />",
    "anterior": "<path d=\"M14.5 5 8 12l6.5 7\" stroke-width=\"2.4\" />",
    "siguiente": "<path d=\"M9.5 5 16 12l-6.5 7\" stroke-width=\"2.4\" />",
    "destello": "<path d=\"M11 3l1.6 5.4L18 10l-5.4 1.6L11 17l-1.6-5.4L4 10l5.4-1.6Z\" fill=\"#f7c948\" /><path d=\"M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z\" fill=\"#f6c6d8\" />",
    "lo-que-viene": "<circle cx=\"12\" cy=\"12\" r=\"8.5\" fill=\"#fff6e8\" /><path d=\"M12 7.5V12l3.2 2\" stroke=\"#e58bb1\" stroke-width=\"2.1\" /><circle cx=\"12\" cy=\"12\" r=\"1.1\" fill=\"#f7c948\" stroke=\"none\" />",
    "aviso": "<path d=\"M12 4 21 19.5H3Z\" fill=\"#f7c948\" /><path d=\"M12 10v4.2\" stroke-width=\"2.2\" /><circle cx=\"12\" cy=\"17\" r=\"1\" fill=\"#4a2436\" stroke=\"none\" />",
    "pdf": "<path d=\"M6.5 3.5h7L18.5 8v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z\" fill=\"#fff6e8\" /><path d=\"M13.5 3.5V8h5\" fill=\"#f6c6d8\" /><rect x=\"6.8\" y=\"12.5\" width=\"10.4\" height=\"4.6\" rx=\"1.2\" fill=\"#e63946\" stroke=\"none\" /><text x=\"12\" y=\"16\" text-anchor=\"middle\" font-size=\"3.6\" font-weight=\"800\" fill=\"#fff\" stroke=\"none\" font-family=\"Poppins, sans-serif\">PDF</text>",
    "instalar": "<rect x=\"7\" y=\"2.8\" width=\"10\" height=\"18.4\" rx=\"2.4\" fill=\"#fff6e8\" /><path d=\"M10.5 5.2h3\" /><path d=\"M12 8.5v6M9.3 12l2.7 2.7L14.7 12\" stroke=\"#2fae7d\" stroke-width=\"2.1\" /><path d=\"M10.8 18.6h2.4\" stroke-width=\"2.2\" />",
    "cashback": "<circle cx=\"10\" cy=\"13.5\" r=\"6.5\" fill=\"#f7c948\" /><path d=\"M10 9.8v7.4M12.4 11.2c-.6-.7-1.4-1-2.4-1-1.4 0-2.4.7-2.4 1.7 0 2.4 4.9 1.3 4.9 3.6 0 1-1.1 1.7-2.5 1.7-1 0-1.9-.4-2.4-1.2\" stroke-width=\"1.5\" /><path d=\"M18.6 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7Z\" fill=\"#f6c6d8\" />",
    "interes": "<circle cx=\"7.5\" cy=\"7.5\" r=\"3.4\" fill=\"#8fe3bb\" /><circle cx=\"16.5\" cy=\"16.5\" r=\"3.4\" fill=\"#f6c6d8\" /><path d=\"M18.5 5 5.5 19\" stroke=\"#d99a06\" stroke-width=\"2.2\" />",
    "comision": "<path d=\"M6 3.5h12V20l-2-1.4L14 20l-2-1.4L10 20l-2-1.4L6 20Z\" fill=\"#fff6e8\" /><path d=\"M9 8h6M9 11.5h6M9 15h3.5\" stroke=\"#e58bb1\" />",
    "comida": "<path d=\"M7 3.5v6M4.8 3.5v3.2a2.2 2.2 0 0 0 4.4 0V3.5M7 9.5V20.5\" stroke=\"#2fae7d\" stroke-width=\"2\" /><path d=\"M16.5 3.5c-1.6 1.8-2.2 4.6-1.4 7 .4 1.2 1.4 1.8 1.4 3v7\" fill=\"#f6c6d8\" />",
    "chucheria": "<circle cx=\"12\" cy=\"12\" r=\"5\" fill=\"#f6c6d8\" /><path d=\"M12 8.5a3.5 3.5 0 0 1 3.4 4.4M12 15.5a3.5 3.5 0 0 1-3.4-4.4\" stroke=\"#fff\" stroke-width=\"2\" /><path d=\"M7.4 9 3.5 6.5v5L7.4 13M16.6 9l3.9-2.5v5L16.6 13\" fill=\"#f7c948\" />",
    "colegio": "<path d=\"M4 20v-9l8-5 8 5v9Z\" fill=\"#cdb4f6\" /><path d=\"M2.5 11.5 12 5.5l9.5 6\" stroke-width=\"2.1\" /><rect x=\"10\" y=\"14.5\" width=\"4\" height=\"5.5\" fill=\"#fff6e8\" /><circle cx=\"12\" cy=\"10.8\" r=\"1.6\" fill=\"#f7c948\" /><path d=\"M12 5.5V3M12 3h3.4l-1 1.2 1 1.2H12\" fill=\"#f6c6d8\" />",
    "internet-cel": "<rect x=\"8\" y=\"3\" width=\"8\" height=\"18\" rx=\"2\" fill=\"#a8dadc\" /><path d=\"M10.8 18.4h2.4\" stroke-width=\"2\" /><path d=\"M9.6 10.2a3.4 3.4 0 0 1 4.8 0M10.9 12.4a1.6 1.6 0 0 1 2.2 0\" stroke=\"#4a2436\" stroke-width=\"1.8\" /><circle cx=\"12\" cy=\"14.4\" r=\".9\" fill=\"#4a2436\" stroke=\"none\" />",
    "salud": "<path d=\"M12 20.5S4 15.6 4 9.9A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.9c0 5.7-8 10.6-8 10.6Z\" fill=\"#f6c6d8\" /><path d=\"M7 12h3l1.2-2.4 1.8 4 1.2-1.6H17\" stroke=\"#fff\" stroke-width=\"1.9\" />",
    "familia": "<circle cx=\"8\" cy=\"7.5\" r=\"3\" fill=\"#f6c6d8\" /><path d=\"M3.2 20c.5-3 2.4-4.5 4.8-4.5s4.3 1.5 4.8 4.5\" fill=\"#f6c6d8\" /><circle cx=\"16.4\" cy=\"8.5\" r=\"2.6\" fill=\"#a8dadc\" /><path d=\"M14.8 15.8c2.5-.3 4.5 1.2 5 4.2h-4.2\" fill=\"#a8dadc\" /><path d=\"M11.2 13.4c.5-.8 2.1-.8 2.6 0 .5.7.1 1.6-1.3 2.5-1.4-.9-1.8-1.8-1.3-2.5Z\" fill=\"#e58bb1\" stroke=\"none\" />",
    "compras": "<path d=\"M5 8h14l-1.2 11a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8Z\" fill=\"#f7c948\" /><path d=\"M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5\" /><path d=\"M12 12.8c.8.7 1.2 1.3 1.2 1.9a1.2 1.2 0 1 1-2.4 0c0-.6.4-1.2 1.2-1.9Z\" fill=\"#e58bb1\" stroke=\"none\" />",
    "ocio-viajes": "<path d=\"M3 11.5 21 4l-4.5 16-4.8-6.8L7 15.5Z\" fill=\"#a8dadc\" /><path d=\"M11.7 13.2 21 4M7 15.5l-.8 4.5 3-2.3\" />",
    "belleza": "<path d=\"M10 3.2c2.2.6 3.4 2 3.4 4.2v2.6H10.6V5.4c0-.9-.2-1.6-.6-2.2Z\" fill=\"#e58bb1\" /><rect x=\"9.6\" y=\"10\" width=\"4.8\" height=\"3\" fill=\"#f7c948\" /><rect x=\"8.8\" y=\"13\" width=\"6.4\" height=\"7.5\" rx=\"1.2\" fill=\"#cdb4f6\" /><path d=\"M18.4 5l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6Z\" fill=\"#f7c948\" stroke=\"none\" />",
    "transporte": "<rect x=\"4\" y=\"4\" width=\"16\" height=\"13\" rx=\"2.5\" fill=\"#f7c948\" /><path d=\"M4 11h16\" /><rect x=\"6.5\" y=\"6.5\" width=\"4.6\" height=\"3\" rx=\".8\" fill=\"#a8dadc\" stroke=\"none\" /><rect x=\"12.9\" y=\"6.5\" width=\"4.6\" height=\"3\" rx=\".8\" fill=\"#a8dadc\" stroke=\"none\" /><circle cx=\"8\" cy=\"14.2\" r=\"1.1\" fill=\"#fff6e8\" /><circle cx=\"16\" cy=\"14.2\" r=\"1.1\" fill=\"#fff6e8\" /><path d=\"M7 17v2.4M17 17v2.4\" stroke-width=\"2.2\" />",
    "salario": "<rect x=\"3\" y=\"8\" width=\"18\" height=\"11.5\" rx=\"2.5\" fill=\"#8fe3bb\" /><path d=\"M9 8V6a2.5 2.5 0 0 1 2.5-2.5h1A2.5 2.5 0 0 1 15 6v2\" /><path d=\"M3 13h18\" /><rect x=\"10.2\" y=\"11.8\" width=\"3.6\" height=\"2.8\" rx=\".8\" fill=\"#f7c948\" />",
    "regalos": "<rect x=\"4.5\" y=\"10\" width=\"15\" height=\"10\" rx=\"1.5\" fill=\"#f6c6d8\" /><rect x=\"3.5\" y=\"6.8\" width=\"17\" height=\"3.4\" rx=\"1.2\" fill=\"#f7c948\" /><path d=\"M12 6.8V20\" stroke-width=\"2\" /><path d=\"M12 6.8c-2.8.2-4.6-1-4.6-2.6 0-1.3 1.4-2 2.6-1.4 1.4.7 2 2.4 2 4ZM12 6.8c2.8.2 4.6-1 4.6-2.6 0-1.3-1.4-2-2.6-1.4-1.4.7-2 2.4-2 4Z\" fill=\"#8fe3bb\" />",
    "hogar": "<path d=\"M4.5 11 12 4l7.5 7V20h-15Z\" fill=\"#fff6e8\" /><path d=\"M3 11.5 12 3.5l9 8\" stroke=\"#e58bb1\" stroke-width=\"2.1\" /><path d=\"M10 20v-5h4v5\" fill=\"#8fe3bb\" /><path d=\"M12 10.6c.7.6 1.1 1.1 1.1 1.7a1.1 1.1 0 1 1-2.2 0c0-.6.4-1.1 1.1-1.7Z\" fill=\"#e58bb1\" stroke=\"none\" />",
    "ropa": "<path d=\"M8.5 4 3.5 7.5 6 11l1.5-1v10h9V10L18 11l2.5-3.5L15.5 4a3.5 3.5 0 0 1-7 0Z\" fill=\"#cdb4f6\" /><path d=\"M12 12.4c.8.7 1.2 1.3 1.2 1.9a1.2 1.2 0 1 1-2.4 0c0-.6.4-1.2 1.2-1.9Z\" fill=\"#e58bb1\" stroke=\"none\" />",
    "agua": "<path d=\"M12 3.5c3 3.8 5.5 7.2 5.5 10.3a5.5 5.5 0 1 1-11 0C6.5 10.7 9 7.3 12 3.5Z\" fill=\"#a8dadc\" /><path d=\"M9.4 14.6a2.8 2.8 0 0 0 2 3\" stroke=\"#fff\" stroke-width=\"2\" />",
    "luz": "<path d=\"M13 2.8 5 13.5h5L9.2 21.2 19 10h-5.4Z\" fill=\"#f7c948\" />",
    "exportar": "<path d=\"M12 3.5v10M7.8 9.6 12 13.8l4.2-4.2\" stroke=\"#2fae7d\" stroke-width=\"2.1\" /><path d=\"M4 16.5v2A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5v-2\" fill=\"#fff6e8\" /><path d=\"M4 16.5h4l1.6 2h4.8l1.6-2h4\" />",
    "importar": "<path d=\"M12 13.5v-10M7.8 7.6 12 3.4l4.2 4.2\" stroke=\"#e58bb1\" stroke-width=\"2.1\" /><path d=\"M4 16.5v2A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5v-2\" fill=\"#fff6e8\" /><path d=\"M4 16.5h4l1.6 2h4.8l1.6-2h4\" />",
    "deshacer": "<path d=\"M8.5 6 4.5 10l4 4\" stroke=\"#2fae7d\" stroke-width=\"2.2\" /><path d=\"M4.5 10H15a5 5 0 0 1 0 10h-3\" stroke-width=\"2\" />",
    "internet": "<rect x=\"3\" y=\"13\" width=\"18\" height=\"7\" rx=\"2\" fill=\"#a8dadc\" /><path d=\"M6 13V9M18 13V9\" stroke-width=\"2\" /><path d=\"M8.5 5.2a4.6 4.6 0 0 1 7 0M10.2 7.2a2.4 2.4 0 0 1 3.6 0\" stroke=\"#2fae7d\" /><circle cx=\"12\" cy=\"16.5\" r=\".9\" fill=\"#4a2436\" stroke=\"none\" />",
    "celular": "<rect x=\"8\" y=\"3\" width=\"8\" height=\"18\" rx=\"2\" fill=\"#f6c6d8\" /><path d=\"M10.8 18.4h2.4\" stroke-width=\"2\" /><circle cx=\"12\" cy=\"11\" r=\"1.4\" fill=\"#fff6e8\" />",
    "mascotas": "<ellipse cx=\"12\" cy=\"15.5\" rx=\"4\" ry=\"3.2\" fill=\"#ffd6a5\" /><circle cx=\"6.5\" cy=\"11\" r=\"1.7\" fill=\"#f6c6d8\" /><circle cx=\"10\" cy=\"8.5\" r=\"1.7\" fill=\"#f6c6d8\" /><circle cx=\"14\" cy=\"8.5\" r=\"1.7\" fill=\"#f6c6d8\" /><circle cx=\"17.5\" cy=\"11\" r=\"1.7\" fill=\"#f6c6d8\" />",
    "bono": "<rect x=\"4\" y=\"9\" width=\"16\" height=\"11\" rx=\"2\" fill=\"#8fe3bb\" /><path d=\"M12 9v11M4 13h16\" stroke-width=\"2\" /><circle cx=\"12\" cy=\"6\" r=\"2.4\" fill=\"#f7c948\" /><path d=\"M12 4.8v2.4\" stroke-width=\"1.4\" />",
    "gasolina": "<path d=\"M6 21V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15\" fill=\"#f7c948\" /><rect x=\"8.5\" y=\"7\" width=\"5\" height=\"4\" fill=\"#fff6e8\" /><path d=\"M16 10l3 2v6a2 2 0 0 0 4 0V9l-3-3\" fill=\"none\" stroke-width=\"2\" /><path d=\"M4 21h14\" stroke-width=\"2\" />",
  };
  var LABELS = {
    "caldero": "Caldero (inicio)",
    "cofres": "Cofres / cuentas (cofre cerrado)",
    "libro": "Libro / movimientos (libro abierto)",
    "mapa": "Mapa del mes (mapa con ruta y pin)",
    "tesoro": "Tesoro (gema con monedas)",
    "hechizo-lector": "Hechizo lector (varita sobre PDF)",
    "pocion": "Poción de ahorro (frasco)",
    "dragon": "Dragón Qik / tarjeta de crédito",
    "gasto": "Gasto / Salió (moneda rosa, flecha saliendo)",
    "ingreso": "Ingreso / Entró (moneda menta, flecha entrando)",
    "mover": "Mover / transferencia (dos flechas)",
    "efectivo": "Efectivo (billete)",
    "banco": "Cuenta bancaria (edificio)",
    "tarjeta": "Tarjeta",
    "dolar": "Cuenta en dólares (moneda dorada)",
    "compartida": "Cuenta compartida (dos personas)",
    "inversion": "Inversión (gráfica que sube)",
    "cooperativa": "Cooperativa (personas en círculo)",
    "garantia": "Garantía / bloqueado / respaldo (escudo con candado)",
    "recurrente": "Recurrente / compromiso (calendario con flechas)",
    "categoria": "Categoría (etiqueta)",
    "prestamo": "Préstamo / deuda (mano con moneda)",
    "meta": "Meta (diana con flecha)",
    "editar": "Editar (lápiz dorado)",
    "eliminar": "Eliminar (papelera rosa)",
    "buscar": "Buscar (lupa)",
    "filtrar": "Filtrar (embudo lila)",
    "anadir": "Añadir (+)",
    "cerrar": "Cerrar / quitar (×)",
    "confirmado": "Confirmado (círculo menta con ✓)",
    "anterior": "Mes anterior (‹)",
    "siguiente": "Mes siguiente (›)",
    "destello": "Te queda / magia (destello dorado)",
    "lo-que-viene": "Lo que viene / pendientes (reloj)",
    "aviso": "Aviso (triángulo dorado)",
    "pdf": "Documento PDF",
    "instalar": "Instalar app (teléfono con descarga)",
    "cashback": "Cashback / recompensas (moneda con destello)",
    "interes": "Intereses / ganancia (%)",
    "comision": "Comisión / cargo (recibo)",
    "comida": "Categoría comida (cubiertos)",
    "chucheria": "Categoría chuchería/dulce (caramelo)",
    "colegio": "Categoría colegio/estudio (escuela)",
    "internet-cel": "Categoría internet y cel (teléfono con wifi)", "internet": "Categoría internet (router wifi)", "celular": "Categoría celular (teléfono)", "mascotas": "Categoría mascotas (huella)", "bono": "Categoría bono (regalo con moneda)", "gasolina": "Categoría gasolina (surtidor)",
    "salud": "Categoría salud (corazón con pulso)",
    "familia": "Categoría familia (personas con corazón)",
    "compras": "Categoría compras/Temu/personal (bolsa)",
    "ocio-viajes": "Categoría ocio/viajes (avión de papel)",
    "belleza": "Categoría belleza (labial)",
    "transporte": "Categoría transporte (autobús)",
    "salario": "Categoría salario/trabajo (maletín)",
    "regalos": "Categoría regalos (caja de regalo)",
    "hogar": "Categoría hogar/alquiler (casa)",
    "ropa": "Categoría ropa (camiseta)",
    "agua": "Categoría agua (gota)",
    "luz": "Categoría luz (rayo)",
    "exportar": "Exportar respaldo (bandeja, flecha baja)",
    "importar": "Importar respaldo / foto (bandeja, flecha sube)",
    "deshacer": "Deshacer (flecha atrás)"
  };
  // Pestañas inferiores, en orden: clave de tab -> [etiqueta, icono]
  var TABS = [
    ["inicio", "Caldero", "caldero"],
    ["cuentas", "Cofres", "cofres"],
    ["movimientos", "Libro", "libro"],
    ["plan", "Mapa", "mapa"],
    ["metas", "Tesoro", "tesoro"]
  ];
  function icon(name, size, className) {
    var inner = INNER[name];
    if (!inner) return "";
    var s = size || 22;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true"' +
      (className ? ' class="' + className + '"' : "") +
      ' style="flex-shrink:0" stroke="' + INK + '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      inner + "</svg>";
  }
  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  // Mismas reglas (mismo orden) que CategoryIcon en Muse.
  function categoryIconName(name, kind) {
    var n = norm(name);
    if (/comida|mercado|colmado|super|almuerzo|cena|desayuno/.test(n)) return "comida";
    if (/chucheria|dulce|antojo|snack/.test(n)) return "chucheria";
    if (/colegio|escuela|estudio|universidad|libro|curso/.test(n)) return "colegio";
    if (/internet y cel|internet\/cel|internet y celular/.test(n)) return "internet-cel";
    if (/mascota|perro|gato|veterinari|pet/.test(n)) return "mascotas";
    if (/bono|bonificacion|gratificacion|extra salarial/.test(n)) return "bono";
    if (/gasolina|combustible|diesel|gasoil/.test(n)) return "gasolina";
    if (/internet|wifi|router|fibra|banda ancha/.test(n)) return "internet";
    if (/celular|cel\b|telefono|movil|claro|altice|datos moviles|recarga/.test(n)) return "celular";
    if (/salud|medic|farmacia|doctor/.test(n)) return "salud";
    if (/familia|hijo|mama|papa|casa de/.test(n)) return "familia";
    if (/temu|compra|tienda|personal/.test(n)) return "compras";
    if (/ocio|viaje|vacacion|salida|paseo/.test(n)) return "ocio-viajes";
    if (/belleza|pelo|una|maquillaje|salon/.test(n)) return "belleza";
    if (/transporte|pasaje|carro|motor|uber|taxi|peaje/.test(n)) return "transporte";
    if (/salario|sueldo|trabajo|nomina|quincena|pago laboral/.test(n)) return "salario";
    if (/regalo/.test(n)) return "regalos";
    if (/hogar|alquiler|renta|vivienda/.test(n)) return "hogar";
    if (/ropa|zapato|vestido/.test(n)) return "ropa";
    if (/agua/.test(n)) return "agua";
    if (/luz|electric/.test(n)) return "luz";
    if (/cashback|recompensa/.test(n)) return "cashback";
    if (/interes|ganancia/.test(n)) return "interes";
    if (/comision|comisiones|cargo|cargos extras|impuesto|dgii|ley 30/.test(n)) return "interes";
    return kind === "income" ? "ingreso" : "categoria";
  }
  // Mismas reglas que AccountIcon en Muse (nombre manda sobre tipo).
  function accountIconName(kind, name, currency) {
    var n = norm(name);
    if (/compartida/.test(n)) return "compartida";
    if (/cooperativa/.test(n)) return "cooperativa";
    if (/garantia/.test(n)) return "garantia";
    if (currency === "USD" || /dolar/.test(n)) return "dolar";
    if (kind === "cash") return "efectivo";
    if (kind === "credit") return "dragon";
    if (kind === "investment") return "inversion";
    if (kind === "blocked") return "garantia";
    return "banco";
  }
  // Mismas reglas que MovementIcon en Muse.
  function movementIconName(type) {
    switch (type) {
      case "income": return "ingreso";
      case "expense": return "gasto";
      case "transfer": return "mover";
      case "card_payment": return "tarjeta";
      case "loan_received": case "loan_payment": return "prestamo";
      case "interest": return "interes";
      case "fee": return "comision";
      case "cashback": case "cashback_pending": return "cashback";
      default: return "categoria";
    }
  }
  var api = {
    palette: PALETTE, labels: LABELS, tabs: TABS, inner: INNER, iconNames: Object.keys(INNER),
    icon: icon,
    categoryIconName: categoryIconName,
    accountIconName: accountIconName,
    movementIconName: movementIconName,
    categoryIcon: function (name, kind, size) { return icon(categoryIconName(name, kind), size || 20); },
    accountIcon: function (kind, name, currency, size) { return icon(accountIconName(kind, name, currency), size || 24); },
    movementIcon: function (type, size) { return icon(movementIconName(type), size || 20); }
  };
  root.PocimaIcons = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
