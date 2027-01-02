// Lo nuevo de InstalaCalc, por fecha de publicación en instalacalc.es (hora de
// Madrid), lo más reciente primero. Cada entrada sale de lo publicado en la
// rama main: al publicar algo que se note al usarla, se añade aquí.

export interface ReleaseNote {
  /** Fecha de publicación, AAAA-MM-DD. */
  date: string;
  title: string;
  items: ReadonlyArray<string>;
  /** Página donde se ve lo principal. */
  href?: string;
}

export const releaseNotes: ReadonlyArray<ReleaseNote> = [
  {
    date: "2027-01-02",
    title: "Potencia máxima del circuito y la planta en el móvil",
    href: "/electricidad/caida-de-tension",
    items: [
      "Si dices qué circuito de la vivienda es, «Potencia máx.» no pasa de lo que deja su automático, y avisa si la línea no cumple con él.",
      "En el móvil, en la planta de una vivienda, las flechas de la página ya no tapan enchufes ni el cuadro. El plano se puede apartar un poco para ver lo que quede debajo de un botón.",
      "En el móvil, la barra de abajo de Memorias y de Presupuestos ya no tapa la última línea de la página.",
    ],
  },
  {
    date: "2026-12-31",
    title: "Diez boletines oficiales más",
    href: "/documentos",
    items: [
      "El certificado de instalación sale sobre su modelo oficial también en Andalucía, Aragón, Baleares, Canarias, Cataluña, Extremadura, Galicia, Madrid, Ceuta y Melilla, relleno casilla a casilla. Ya son catorce comunidades y las dos ciudades autónomas.",
      "Extremadura y Melilla estrenan también su memoria técnica oficial.",
      "En la Comunitat Valenciana, Asturias y Castilla y León el boletín se hace en la aplicación o en el trámite telemático de cada una: ahí sigue el borrador, con los datos en orden para copiarlos.",
    ],
  },
  {
    date: "2026-12-31",
    title: "Las calculadoras comprueban también el mínimo del circuito",
    href: "/electricidad/caida-de-tension",
    items: [
      "Caída de tensión ya no dice «Cumple» si el cable no llega a la sección mínima del circuito, de la derivación individual o de la línea general. Te dice cuántos mm² hacen falta.",
      "En una vivienda, si no dices qué circuito es y su mínimo podría no cumplirse, Sección de cable y Caída de tensión ponen «Cumple, falta un dato».",
      "Al llevar el cálculo a Memorias, el circuito llega con su código, su nombre y su tipo, y se comprueba su sección mínima.",
      "En la recarga de un garaje, la previsión cuenta la potencia de las estaciones que instalas cuando pasa de la mínima, y avisa si hay más estaciones que plazas.",
    ],
  },
  {
    date: "2026-12-30",
    title: "Cuadro y Dibuja tu plano, con el diseño nuevo",
    href: "/cuadro",
    items: [
      "En el móvil, el cuadro queda más arriba y ocupa todo el ancho de la pantalla, así que las bornas se tocan mejor.",
      "La primera vez que entras en Cuadro, el dibujo sale antes, también con mala cobertura.",
      "En los móviles estrechos, la instrucción del siguiente cable se lee entera.",
      "Dibuja tu plano empieza por lo que quieres hacer, en blanco o calcando, y enseña las plantas hechas en una sola lámina.",
    ],
  },
  {
    date: "2026-12-30",
    title: "Menos vueltas en el móvil",
    href: "/presupuesto",
    items: [
      "Presupuestos lleva abajo el total y el botón del PDF, sin bajar hasta el final.",
      "En Memorias, «Intro» pasa al campo siguiente y, al acabar un apartado, al siguiente dato que falta.",
      "Sin cobertura, si el impreso de tu comunidad no está guardado, la vista previa lo dice en vez de salir en blanco.",
    ],
  },
  {
    date: "2026-12-28",
    title: "Revisión a fondo de toda la web",
    href: "/documentos",
    items: [
      "Memorias mira más cosas: el límite del 5 % en la recarga del coche, el cable de un motor al 125 % y si falta el protector contra sobretensiones. El unifilar dibuja también la línea general y sus fusibles. Si tienes una memoria a medias, ábrela y repásala.",
      "Recarga de vehículo eléctrico y autoconsumo comprueban también que el cable aguante la intensidad, no solo la caída de tensión.",
      "Presupuestos no pone a un metro el precio de un rollo, entiende descuentos como «40+10» al importar la tarifa y te avisa si escribes «1.500», que se lee como 1,5.",
      "En la Agenda, una inspección negativa sigue pendiente hasta que apuntes la nueva, y se pregunta antes de cerrar un formulario sin guardar.",
      "Planos lee mejor los archivos con la unidad equivocada, cortados o con líneas perdidas, las hojas giradas y las plantas que se repiten, y abre los PDF en más navegadores.",
      "Con la web abierta en dos pestañas, lo que guardas en una no borra lo de la otra.",
      "Sin cobertura: si la descarga se corta, sigues con la versión que ya tenías.",
    ],
  },
  {
    date: "2026-12-26",
    title: "La teleco del edificio, de la antena al RITI",
    href: "/planos",
    items: [
      "Con el plano de un edificio, Planos monta la red entera: antenas, cabecera, derivadores, PAU, distribuidores, arqueta y registros principales, con su recuento y en 3D.",
      "Calcula el nivel de la TDT en cada toma, propone el derivador de cada planta y dibuja el esquema de principio, que se puede descargar.",
      "Da la lista de material y el montaje paso a paso, y un índice te lleva a cada parte.",
      "Guía nueva: cómo se hace una ICT paso a paso.",
    ],
  },
  {
    date: "2026-12-25",
    title: "Instrucciones de uso para tu cliente",
    href: "/documentos",
    items: [
      "Memorias prepara las instrucciones de uso y mantenimiento que el REBT pide dar al titular con el certificado: su cuadro circuito a circuito, qué hacer si se va la luz, qué revisar y cada cuánto, con el unifilar y el croquis. No gastan otro documento, y van también en el ZIP de la obra.",
      "Si una página falla al cargar, por ejemplo sin cobertura, sale un aviso en español con «Probar otra vez» y no pierdes lo que hay en el resto de la web.",
      "Presupuestos abre antes en el móvil.",
      "Los datos de tu cuenta tienen una copia de seguridad diaria. Está explicada en Privacidad.",
    ],
  },
  {
    date: "2026-12-25",
    title: "Cinco guías nuevas para dudas de obra",
    href: "/guias",
    items: [
      "Qué sección de cable poner según los kW y los metros, en monofásica y trifásica.",
      "Diámetro de tubo según los cables, con las tablas de empotrado, superficie y enterrado.",
      "Caída de tensión máxima de cada tramo, en % y en voltios.",
      "Toma de tierra: qué ohmios buscar y cuántas picas poner según el terreno.",
      "Cuadro de telecomunicaciones de una vivienda: medidas, enchufes y tubos.",
    ],
  },
  {
    date: "2026-12-25",
    title: "Diseño nuevo, en el móvil y en el ordenador",
    href: "/",
    items: [
      "Las herramientas salen ahora como un esquema unifilar: cada una cuelga de la línea con su contacto, que se cierra al tocarla.",
      "En el móvil, los datos de las calculadoras van sin cajas y con las cifras en grande. El modo obra conserva las casillas marcadas.",
      "Caída de tensión dibuja la línea con tus datos: cuánta tensión sale del cuadro, cuánta llega y dónde está el límite.",
      "El piso de ejemplo de la portada sale en 3D con muebles, como en Planos.",
      "En el iPhone, la barra del resultado ya no enseña cortada la línea de debajo.",
    ],
  },
  {
    date: "2026-12-24",
    title: "Tu plan, más claro y sin sorpresas",
    href: "/precios",
    items: [
      "Con documentos sueltos eliges en cada obra: con tu logo o con uno de los gratis del mes. Una obra que hiciste gratis también se puede pasar a tu logo.",
      "Si abres un edificio con el plan Gratis o Pro, ya no gasta tu plano: puedes abrir después uno de una sola planta.",
      "Pro descarga las memorias y Pro con planos abre sus planos también sin cobertura.",
      "La tabla de Precios incluye el cuadro en 3D, el catálogo de material y el croquis.",
    ],
  },
  {
    date: "2026-12-24",
    title: "Dibuja tu plano, aunque no tengas ninguno",
    href: "/planos/dibujar",
    items: [
      "Dibuja la vivienda desde el móvil, con el dedo y con las medidas que tomas en la obra. Los muros salen solos entre las estancias.",
      "Calca una foto, un escaneo o un PDF: la hoja se endereza sola y lo que trazas se pega a las paredes.",
      "«Poner lo que pide la norma»: cuadro, luces, interruptores y enchufes con los mínimos de la ITC-BT-25, cada uno en su circuito.",
      "Plano en PDF a escala, con cotas, leyenda y cajetín, y en DXF por capas. Gratis y sin cuenta.",
      "Ábrelo en 3D y, con Pro con planos, saca los metros de tubo y de cable, el material, el presupuesto y la memoria.",
    ],
  },
  {
    date: "2026-12-24",
    title: "El croquis del trazado, dibujado en la memoria",
    href: "/documentos",
    items: [
      "La ITC-BT-04 lo pide y hasta ahora se hacía a mano. Al llevar un plano a la memoria, sale a escala, con sus medidas, los mecanismos y el recorrido de cada circuito.",
      "Va dentro del impreso oficial en Canarias, Galicia, Castilla-La Mancha, Asturias, La Rioja y Murcia. En las demás, en una hoja adjunta con su cajetín.",
      "Si cambias una sección o un automático en la memoria, la leyenda del croquis cambia también. Con Pro con planos.",
      "Desde cualquier plano que abras en 3D puedes sacar la hoja con la instalación en PDF y un DXF con los circuitos por capas.",
    ],
  },
  {
    date: "2026-12-24",
    title: "Más cómodo con el móvil en la mano",
    href: "/planos",
    items: [
      "Planos: el modelo 3D sale antes, sin tener que bajar tanto, y dos flechas mueven la página sin girarlo.",
      "Cuadro: si el dedo cae entre dos bornas, te pregunta cuál querías con dos botones grandes.",
      "Calculadoras: los datos empiezan más arriba.",
    ],
  },
  {
    date: "2026-12-24",
    title: "Tus planos en 3D, mucho más parecidos a la obra",
    href: "/planos",
    items: [
      "Luz de día y de noche, muros con su grosor, puertas, ventanas, suelos y los mecanismos con su placa y su tecla.",
      "Al elegir un circuito, la corriente sale del cuadro y llega a cada punto.",
      "«Medir»: marca dos puntos del modelo y te da la distancia, la horizontal y la vertical.",
      "Al recorrerlo por dentro, un plano pequeño te dice dónde estás. Toca una estancia y vas a ella.",
      "En los edificios, «Fachada» lo cierra con sus ventanas, terrazas y cubierta. Toca una vivienda y se abre por ella.",
      "«Guardar imagen», para enseñársela al cliente. Los muebles son de ejemplo, se quitan con un botón y no cambian ninguna medida.",
    ],
  },
  {
    date: "2026-12-24",
    title: "El cuadro en 3D, y un esquema más claro",
    href: "/cuadro",
    items: [
      "«En 3D»: el cuadro con su caja, su carril y sus aparatos a medida real. Lo cableas igual que en el esquema y lo ves con puerta, con tapa o sin tapa.",
      "El esquema dibuja cada salida debajo de su automático, los cables ordenados sin que uno tape a otro y cada uno con el grosor de su sección.",
      "Una línea debajo del dibujo dice qué está pasando y qué toca hacer.",
    ],
  },
  {
    date: "2026-12-24",
    title: "Cuatro calculadoras nuevas, y la de sección de cable mucho más completa",
    href: "/calculadoras",
    items: [
      "Puesta a tierra: elige el terreno o mete una pica de prueba, y te dice la resistencia que tendrás y cuántas picas faltan para llegar a la que buscas.",
      "Factor de potencia: los kvar de la batería de condensadores con tus medidas o con la factura, y lo que dejas de pagar de reactiva.",
      "Canalizaciones de la ICT: tubos de cada tramo, arquetas, recintos y registros según los usuarios del edificio.",
      "Fibra óptica: atenuación del edificio, potencia que llega con divisores y cuántas fibras lleva el cable.",
      "Sección de cable: ahora también enterrado, en aluminio, con calor, con varios circuitos juntos y para motores y lámparas de descarga.",
      "Línea general y derivación individual: solo salen las formas de instalación que admite el reglamento, y en las viviendas, solo cobre.",
      "Previsión de cargas: también para edificios de oficinas y naves, con tarifa nocturna y con la recarga de coches del garaje sumada.",
      "Autoconsumo: si falta el precio de la batería o el de los excedentes, te lo dice, en vez de dar un retorno mejor de lo que es.",
      "Las memorias y los planos usan ese mismo cálculo: las derivaciones y la línea general se eligen también por intensidad, y la línea general comprueba su fusible.",
      "En las casillas que admiten números negativos, como los dBm, hay un botón para cambiar el signo desde el móvil.",
    ],
  },
  {
    date: "2026-12-24",
    title: "Más comprobaciones en el cuadro, las etiquetas, los presupuestos y las memorias",
    href: "/cuadro",
    items: [
      "El cuadro avisa si un automático es demasiado grande para su cable o mayor que el interruptor general.",
      "Las etiquetas de los diferenciales dicen justo los circuitos que cuelgan de cada uno, con el mismo reparto que el cuadro y la memoria.",
      "Del plano al presupuesto y a la memoria: los diferenciales salen del calibre que pide el interruptor general, y el presupuesto dice qué queda sin contar.",
      "Memorias: el esquema unifilar se lee bien aunque haya muchos diferenciales, y avisa si un local no tiene ninguno o si hay dos seguidos con la misma sensibilidad.",
      "Agenda: si una ficha guardada se estropea, las demás se recuperan.",
    ],
  },
  {
    date: "2026-12-23",
    title: "Vuelve a una versión anterior, y menos que bajar en el móvil",
    href: "/presupuesto",
    items: [
      "«Versiones», en Presupuestos y en Memorias: guarda con un nombre cómo está el trabajo y vuelve a ello cuando quieras. Antes de recuperar una versión, se guarda también lo que tenías. Con Pro con planos, también para las correcciones de tus planos.",
      "Las versiones se quedan en tu dispositivo y van en la copia de seguridad.",
      "En el móvil, Memorias y el Cuadro enseñan antes el trabajo: los ejemplos, las copias y los textos largos quedan recogidos.",
      "El modelo 3D va más suelto al girarlo y al recorrerlo por dentro.",
      "En el iPhone, la página ya no se acerca sola al tocar una casilla.",
    ],
  },
  {
    date: "2026-12-23",
    title: "De Pro a Pro con planos, pagando solo la diferencia",
    href: "/precios",
    items: ["Si ya tienes Pro, pasas a Pro con planos desde Tu cuenta sin cancelar. Se descuentan los días de Pro que no has usado, ves el importe antes de pagar y tu fecha de renovación no cambia."],
  },
  {
    date: "2026-12-22",
    title: "Desistir de una compra, en la propia web",
    href: "/desistir",
    items: ["Si te echas atrás con un plan o con documentos, lo dices en un minuto desde el pie de cualquier página, sin entrar en tu cuenta, y te llega un justificante con la fecha y la hora."],
  },
  {
    date: "2026-12-22",
    title: "Todo lo de una obra en un ZIP, y cómo sale la memoria en tu comunidad",
    href: "/obras",
    items: [
      "«Descargar todo (ZIP)» en la ficha de cada obra: presupuestos, memoria y certificado, actas y partes con sus fotos. Eliges qué va dentro, y tus costes y tu margen no salen.",
      "Si la memoria de esa obra gasta un documento de tu plan, te avisa antes y solo entra si la marcas.",
      "«Ver cómo sale en tu comunidad», en Precios y en Memorias: pasa las páginas del impreso de cada comunidad, relleno con una vivienda inventada, sin cuenta.",
      "El cuadro recién abierto ya no parece mal hecho: dice por dónde empezar, y la lista de lo que falta sale cuando empiezas a cablear.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Presupuestos que se firman en el móvil, y fotos en partes y actas",
    href: "/presupuesto",
    items: [
      "Condiciones: escribe una vez tu forma de pago, plazo y garantía, y salen en cada presupuesto nuevo y en su PDF.",
      "Cada presupuesto dice si es un borrador, está enviado, aceptado o rechazado. El cliente puede firmarlo en la pantalla, y firmado ya no se cambia.",
      "Si tu cliente es un particular y firma en su casa, el presupuesto lleva la hoja oficial de desistimiento que pide la ley, con los datos de tu empresa, y te dice hasta qué día puede echarse atrás.",
      "«Pasar a parte de trabajo»: del presupuesto aceptado sale el parte con el cliente, la obra y el material para marcar.",
      "Duplica un presupuesto o guárdalo como plantilla para los trabajos que repites.",
      "Costes y margen: apunta lo que te cuesta y mira lo que te queda. Solo lo ves tú.",
      "Hasta 8 fotos en cada parte y en cada acta, que salen al final del PDF. Se quedan en tu dispositivo y puedes incluirlas en la copia de seguridad.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Cada obra con todo lo suyo, también sin cuenta",
    href: "/obras",
    items: [
      "Página Obras: cada obra de tu agenda con su presupuesto, su memoria, sus actas, sus partes y sus citas, y la lista de lo que falta para cerrarla.",
      "La memoria se guarda con su obra en el dispositivo: puedes llevar varias a la vez y volver a cualquiera sin perder nada.",
      "Elige el cliente de la agenda en Presupuestos y en Memorias. La ficha del cliente guarda NIF, domicilio, código postal, localidad y provincia, y el presupuesto los imprime.",
      "Al descargar el certificado, apunta la obra en la agenda con su fecha y, si toca, la próxima inspección periódica (ITC-BT-05).",
      "«Pasar el cuadro a la memoria» desde el cuadro, y «Añadir este circuito a la memoria» desde las calculadoras de caída de tensión, sección de cable y recarga del coche eléctrico.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Menos sustos al descargar y enviar",
    href: "/copia",
    items: [
      "Memorias: antes de gastar un documento en una obra nueva, te enseña el NIF, la dirección y el código postal con que se reconoce la obra. Si después cambias uno, cuenta como otra.",
      "Botón «Enviar» en Memorias, Presupuestos, Partes, Actas y la hoja del cuadro: el PDF va directo a WhatsApp o al correo desde el móvil.",
      "Copia de todo lo guardado en el dispositivo (presupuestos, partes, actas, agenda, cuadros y cálculos) y aviso en iPhone para que Safari no lo borre.",
      "Menos tecleo: con cuenta, «Usar siempre estos datos» guarda tu empresa para las memorias nuevas, y el acta nueva trae el técnico y el aparato de medida de la anterior.",
      "Página de contacto y «¿Ves algo raro? Avísanos» en las calculadoras, Memorias y el cuadro.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Cuadro eléctrico: monta y cablea el cuadro",
    href: "/cuadro",
    items: [
      "Varios cuadros guardados, con plantillas, «Siguiente cable» y comprobación de lo cableado.",
      "Hoja del cuadro en PDF para el cliente, «Llevar al presupuesto» con el material y «Hacer las etiquetas».",
    ],
  },
  {
    date: "2026-12-21",
    title: "Memorias más completas",
    href: "/documentos",
    items: [
      "Memorias comprueba la línea general de alimentación, los diferenciales, la potencia prevista y la intensidad de cortocircuito.",
      "Tras crear la cuenta o entrar, vuelves a la obra en la que estabas.",
      "Privacidad, condiciones de compra y preguntas frecuentes al día.",
    ],
  },
  {
    date: "2026-12-20",
    title: "Retomar el trabajo donde lo dejaste",
    items: [
      "El expediente abierto y los últimos guardados, a mano desde la portada y desde En la obra.",
      "Se guarda al salir de la obra y avisa si algo no se ha podido guardar.",
      "El edificio en 3D de la portada se mueve con más soltura en el móvil.",
    ],
  },
  {
    date: "2026-12-19",
    title: "Sin cobertura, con menos descarga",
    href: "/instalar",
    items: ["La app guarda los impresos oficiales de tu comunidad (los de todas, si lo pides) y al actualizarse solo baja lo que ha cambiado."],
  },
  {
    date: "2026-12-18",
    title: "Del plano al papeleo",
    href: "/planos",
    items: [
      "Lo medido en el plano pasa a la memoria, al boletín y al presupuesto sin volver a teclearlo.",
      "Catálogo de material con margen e importación de tarifas en Excel, CSV y BC3 en el presupuesto.",
      "Unifilar: los circuitos conflictivos van tras el último diferencial.",
      "Menú con todas las calculadoras juntas y Presupuestos a mano.",
    ],
  },
  {
    date: "2026-12-17",
    title: "Memorias y certificados oficiales",
    href: "/documentos",
    items: [
      "Memoria técnica sobre los impresos oficiales de 15 comunidades y certificados oficiales de País Vasco, Castilla-La Mancha, Cantabria, Navarra, Murcia y La Rioja.",
      "Intensidad de cortocircuito en el cuadro y casillas que se pueden editar en el PDF.",
      "Informes PDF de las calculadoras con código para comprobarlos en /verificar.",
      "Planes Pro y documentos sueltos.",
    ],
  },
  {
    date: "2026-12-16",
    title: "InstalaCalc abre en instalacalc.es",
    href: "/calculadoras",
    items: ["Calculadoras eléctricas (REBT) y de telecomunicaciones (ICT), guías para instaladores y una versión para el móvil que funciona sin cobertura."],
  },
];
