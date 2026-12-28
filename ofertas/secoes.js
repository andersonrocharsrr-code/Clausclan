/* Seções: [ícone, nome, buscas]. Para mudar uma seção, é só mexer na linha dela. */
window.SECOES = [
  ["tv", "TV e vídeo", ["smart tv", "smart tv 32", "smart tv 43", "smart tv 50", "smart tv 55", "smart tv 65", "tv box", "projetor", "suporte para tv", "antena para tv"]],
  ["smartphone", "Celulares", ["celular samsung", "celular motorola", "celular xiaomi", "iphone", "smartwatch", "carregador portátil", "carregador usb c", "capinha de celular"]],
  ["refrigerator", "Eletrodomésticos", ["geladeira", "freezer", "frigobar", "fogão", "cooktop", "forno elétrico", "micro-ondas", "máquina de lavar", "secadora de roupas", "lava-louças", "purificador de água"]],
  ["cooking-pot", "Cozinha", ["air fryer", "liquidificador", "batedeira", "cafeteira", "sanduicheira", "panela de pressão", "jogo de panelas", "jogo de talheres", "jogo de copos", "garrafa térmica"]],
  ["bed-double", "Cama, mesa e banho", ["jogo de cama casal", "jogo de cama solteiro", "edredom", "cobertor", "travesseiro", "toalha de banho", "toalha de mesa", "cortina", "tapete", "rede de dormir"]],
  ["sofa", "Móveis", ["sofá", "guarda-roupa", "cama box casal", "colchão casal", "mesa de jantar", "rack para tv", "cômoda", "armário de cozinha", "cadeira de escritório", "berço"]],
  ["footprints", "Calçados", ["tênis feminino", "tênis masculino", "tênis infantil", "sandália feminina", "chinelo", "bota", "sapatilha", "sapato social"]],
  ["hammer", "Ferramentas", ["furadeira", "parafusadeira", "serra circular", "lixadeira", "jogo de ferramentas", "lavadora de alta pressão", "roçadeira", "motosserra", "gerador", "escada"]],
  ["wind", "Ar e ventilação", ["ar-condicionado 9000 btus", "ar-condicionado 12000 btus", "ar-condicionado portátil", "ventilador de mesa", "ventilador de coluna", "ventilador de teto", "climatizador"]],
  ["laptop", "Informática", ["notebook", "computador", "monitor", "impressora", "teclado", "mouse", "roteador", "ssd", "pen drive", "tablet"]],
  ["headphones", "Som e fones", ["caixa de som", "fone bluetooth", "headset gamer", "soundbar", "microfone", "rádio portátil"]],
  ["gamepad-2", "Games", ["playstation 5", "xbox series", "nintendo switch", "jogo ps5", "jogo nintendo switch", "controle ps5", "controle xbox", "headset gamer", "cadeira gamer"]],
  ["washing-machine", "Limpeza e lavanderia", ["aspirador de pó", "aspirador robô", "ferro de passar", "tanquinho", "vaporizador de roupas", "varal"]],
  ["shirt", "Moda", ["vestido", "camiseta masculina", "camisa polo", "calça jeans", "bermuda", "blusa feminina", "conjunto infantil", "mochila", "relógio masculino"]],
  ["sparkles", "Beleza e saúde", ["secador de cabelo", "chapinha", "escova secadora", "barbeador", "máquina de cortar cabelo", "perfume feminino", "perfume masculino", "medidor de pressão"]],
  ["baby", "Bebês e crianças", ["fralda", "carrinho de bebê", "cadeirinha para carro", "banheira de bebê", "boneca", "carrinho de brinquedo", "bicicleta infantil"]],
  ["dumbbell", "Esporte e lazer", ["bicicleta aro 29", "bicicleta ergométrica", "esteira", "halteres", "bola de futebol", "barraca de camping", "caixa térmica", "piscina"]],
  ["car", "Carro e moto", ["pneu", "capacete", "compressor de ar", "som automotivo", "óleo de motor", "bateria de carro", "aspirador para carro", "carregador veicular", "suporte veicular"]]
];

/* Destaques da tela Seções: [nome da seção, cor, foto]. Fotos que o Anderson mandou, sem fundo, em `fotos/`. Sem foto, vai um desenho em 120x84. */
window.DESTAQUES = [
  ["Eletrodomésticos", "#7cc9a4", '<linearGradient id="dGel" x2="1"><stop stop-color="#eef1f3"/><stop offset=".5" stop-color="#c3cad0"/><stop offset="1" stop-color="#98a2aa"/></linearGradient><rect x="42" y="4" width="36" height="74" rx="4" fill="url(#dGel)"/><path d="M42 29h36" stroke="#6e7982" stroke-width="1.6"/><rect x="46" y="13" width="2.6" height="12" rx="1.3" fill="#5a656e"/><rect x="46" y="34" width="2.6" height="20" rx="1.3" fill="#5a656e"/><rect x="58" y="11" width="13" height="8" rx="1.6" fill="#26323a"/><path d="M60.500 15h5" stroke="#7fe0b4" stroke-width="1.4"/><path d="M46 78v3h6v-3m16 0v3h6v-3" fill="#4a555d"/>'],
  ["Celulares", "#ffd75e", 'fotos/celulares.webp'],
  ["TV e vídeo", "#b794f0", 'fotos/tv.webp'],
  ["Cozinha", "#ff9f7a", 'fotos/cozinha.webp'],
  ["Informática", "#8fa8f5", 'fotos/informatica.webp'],
  ["Móveis", "#e8bd86", 'fotos/moveis.webp'],
  ["Ar e ventilação", "#7fcdea", 'fotos/ar.webp'],
  ["Games", "#c58af2", 'fotos/games.webp']
];

/* Ícones Lucide (lucide.dev, licença ISC). */
window.ICONES = {
 "badge-percent": "<path d=\"M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76\" /> <path d=\"m15 9-6 6\" /> <path d=\"M9 9h.01\" /> <path d=\"M15 15h.01\" />",
 "ticket-percent": "<path d=\"M2 9a3 3 0 1 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 1 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z\" /> <path d=\"M9 9h.01\" /> <path d=\"m15 9-6 6\" /> <path d=\"M15 15h.01\" />",
 "copy": "<rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\" /> <path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\" />",
 "list-checks": "<path d=\"M13 5h8\" /> <path d=\"M13 12h8\" /> <path d=\"M13 19h8\" /> <path d=\"m3 17 2 2 4-4\" /> <path d=\"m3 7 2 2 4-4\" />",
 "plus": "<path d=\"M5 12h14\" /> <path d=\"M12 5v14\" />",
 "arrow-left": "<path d=\"m12 19-7-7 7-7\" /> <path d=\"M19 12H5\" />",
 "chevron-right": "<path d=\"m9 18 6-6-6-6\" />",
 "trending-down": "<path d=\"M16 17h6v-6\" /> <path d=\"m22 17-8.5-8.5-5 5L2 7\" />",
 "tv": "<path d=\"m17 2-5 5-5-5\" /> <rect width=\"20\" height=\"15\" x=\"2\" y=\"7\" rx=\"2\" />",
 "smartphone": "<rect x=\"6\" y=\"2\" width=\"12\" height=\"20\" rx=\"2\" ry=\"2\" /> <path d=\"M12 18h.01\" />",
 "laptop": "<path d=\"M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z\" /> <path d=\"M20.054 15.987H3.946\" />",
 "refrigerator": "<path d=\"M5 6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z\" /> <path d=\"M5 10h14\" /> <path d=\"M15 7v6\" />",
 "cooking-pot": "<path d=\"M2 12h20\" /> <path d=\"M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8\" /> <path d=\"m4 8 16-4\" /> <path d=\"m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8\" />",
 "washing-machine": "<path d=\"M3 6h3\" /> <path d=\"M17 6h.01\" /> <rect width=\"18\" height=\"20\" x=\"3\" y=\"2\" rx=\"2\" /> <circle cx=\"12\" cy=\"13\" r=\"5\" /> <path d=\"M12 18a2.5 2.5 0 0 0 0-5 2.5 2.5 0 0 1 0-5\" />",
 "wind": "<path d=\"M12.8 19.6A2 2 0 1 0 14 16H2\" /> <path d=\"M17.5 8a2.5 2.5 0 1 1 2 4H2\" /> <path d=\"M9.8 4.4A2 2 0 1 1 11 8H2\" />",
 "bed-double": "<path d=\"M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8\" /> <path d=\"M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4\" /> <path d=\"M12 4v6\" /> <path d=\"M2 18h20\" />",
 "sofa": "<path d=\"M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3\" /> <path d=\"M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z\" /> <path d=\"M4 18v2\" /> <path d=\"M20 18v2\" /> <path d=\"M12 4v9\" />",
 "shirt": "<path d=\"M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23\" />",
 "footprints": "<path d=\"M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0\" /> <path d=\"M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0\" /> <path d=\"M16 17h4\" /> <path d=\"M4 13h4\" />",
 "sparkles": "<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\" /> <path d=\"M20 2v4\" /> <path d=\"M22 4h-4\" /> <circle cx=\"4\" cy=\"20\" r=\"2\" />",
 "baby": "<path d=\"M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5\" /> <path d=\"M15 12h.01\" /> <path d=\"M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1\" /> <path d=\"M9 12h.01\" />",
 "dumbbell": "<path d=\"M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z\" /> <path d=\"m2.5 21.5 1.4-1.4\" /> <path d=\"m20.1 3.9 1.4-1.4\" /> <path d=\"M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z\" /> <path d=\"m9.6 14.4 4.8-4.8\" />",
 "hammer": "<path d=\"m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9\" /> <path d=\"m18 15 4-4\" /> <path d=\"m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5\" />",
 "car": "<path d=\"M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2\" /> <circle cx=\"7\" cy=\"17\" r=\"2\" /> <path d=\"M9 17h6\" /> <circle cx=\"17\" cy=\"17\" r=\"2\" />",
 "gamepad-2": "<line x1=\"6\" x2=\"10\" y1=\"11\" y2=\"11\" /> <line x1=\"8\" x2=\"8\" y1=\"9\" y2=\"13\" /> <line x1=\"15\" x2=\"15.01\" y1=\"12\" y2=\"12\" /> <line x1=\"18\" x2=\"18.01\" y1=\"10\" y2=\"10\" /> <path d=\"M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258q-.01-.075-.017-.151A4 4 0 0 0 17.32 5\" />",
 "headphones": "<path d=\"M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3\" />",
 "house": "<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\" /> <path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\" />",
 "layout-grid": "<rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\" />",
 "heart": "<path d=\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\" />",
 "search": "<path d=\"m21 21-4.34-4.34\" /> <circle cx=\"11\" cy=\"11\" r=\"8\" />",
 "ellipsis-vertical": "<circle cx=\"12\" cy=\"12\" r=\"1\" /> <circle cx=\"12\" cy=\"5\" r=\"1\" /> <circle cx=\"12\" cy=\"19\" r=\"1\" />",
 "sliders-horizontal": "<path d=\"M10 5H3\" /> <path d=\"M12 19H3\" /> <path d=\"M14 3v4\" /> <path d=\"M16 17v4\" /> <path d=\"M21 12h-9\" /> <path d=\"M21 19h-5\" /> <path d=\"M21 5h-7\" /> <path d=\"M8 10v4\" /> <path d=\"M8 12H3\" />",
 "x": "<path d=\"M18 6 6 18\" /> <path d=\"m6 6 12 12\" />",
 "chevron-down": "<path d=\"m6 9 6 6 6-6\" />",
 "store": "<path d=\"M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5\" /> <path d=\"M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244\" /> <path d=\"M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05\" />"
};
