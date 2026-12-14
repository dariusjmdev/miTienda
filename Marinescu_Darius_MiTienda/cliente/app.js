"use strict";

const SUPABASE_URL = "https://ptpinwigwwpfzaqvvbgg.supabase.co";
const SUPABASE_KEY = "sb_publishable_W01M7h09bR3XjV2aiVxW3g_vJq7fMCs";

const $ = (id) => document.getElementById(id);
const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const decimal = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fechaHora = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid"
});
const cliente = $("cliente");
const idFicha = new URLSearchParams(location.search).get("id");
const clavePerfil = "apex-moto-perfil";
const estado = {
  clientes: [], categorias: [], productos: null, valoraciones: null,
  categoria: "", busqueda: "", carrito: null, pedidos: null,
  cargandoPerfil: true, guardando: false, compraConfirmada: false
};
let temporizadorAviso;
let ultimaConsultaProductos = 0;
let consultandoStock = false;

class ErrorTienda extends Error {
  constructor(mensaje, general = false) {
    super(mensaje);
    this.general = general;
  }
}

// Las lecturas y escrituras salen del navegador por la API REST de Supabase.
async function pedir(ruta, opciones = {}) {
  if (SUPABASE_KEY === "sb_publishable_PEGA_AQUI_TU_CLAVE" || SUPABASE_URL.includes("TU-PROYECTO")) {
    throw new ErrorTienda("Configura la URL y la clave publishable de Supabase en app.js.", true);
  }

  const salida = new AbortController();
  const plazo = setTimeout(() => salida.abort(), 9000);
  try {
    let respuesta;
    try {
      respuesta = await fetch(SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/" + ruta, {
        ...opciones,
        signal: salida.signal,
        headers: { apikey: SUPABASE_KEY, ...opciones.headers }
      });
    } catch {
      throw new ErrorTienda("No hay conexión con la tienda.", true);
    }

    if (!respuesta.ok) {
      const datos = await respuesta.json().catch(() => null);
      if (datos?.code === "P0001" && datos.message) {
        throw new ErrorTienda(datos.message);
      }

      if (respuesta.status === 401 && !datos?.code?.startsWith("42")) {
        throw new ErrorTienda("No se ha podido conectar con la tienda (401).", true);
      }

      if (respuesta.status === 401 || respuesta.status === 403) {
        throw new ErrorTienda(`No hay permiso para esta operación (${respuesta.status}).`);
      }

      throw new ErrorTienda(`La tienda ha devuelto un error (${respuesta.status}).`);
    }

    if (respuesta.status === 204) return null;
    const contenido = await respuesta.text();
    return contenido ? JSON.parse(contenido) : null;
  } finally {
    clearTimeout(plazo);
  }
}

function rpc(nombre, datos) {
  return pedir("rpc/" + nombre, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos)
  });
}

function elemento(etiqueta, clase, texto) {
  const nodo = document.createElement(etiqueta);
  if (clase) nodo.className = clase;
  if (texto !== undefined) nodo.textContent = texto;
  return nodo;
}

function boton(texto, clase, nombreAccesible) {
  const nodo = elemento("button", clase, texto);
  nodo.type = "button";
  if (nombreAccesible) nodo.setAttribute("aria-label", nombreAccesible);
  return nodo;
}

function aviso(id, texto = "", tipo = "danger") {
  const nodo = $(id);
  nodo.hidden = !texto;
  nodo.textContent = texto;
  nodo.className = `alert aviso alert-${tipo}`;
  if (id === "aviso-operacion") {
    clearTimeout(temporizadorAviso);
    if (texto) temporizadorAviso = setTimeout(() => aviso(id), 8000);
  }
}

function mostrarError(id, contexto, error) {
  const detalle = error instanceof ErrorTienda ? error.message : "La respuesta de la tienda no es válida.";
  if (error.general) aviso("aviso-conexion", detalle);
  if (!error.general || id === "aviso-operacion") {
    aviso(id, `${contexto} ${detalle}`);
  }
}

// Una consulta que falla solo afecta a la sección que necesita sus datos.
async function cargarLista(ruta, idAviso, contexto) {
  aviso(idAviso);
  try {
    const lista = await pedir(ruta);
    if (!Array.isArray(lista)) throw new ErrorTienda("La respuesta no contiene una lista.");
    return lista;
  } catch (error) {
    mostrarError(idAviso, contexto, error);
    return null;
  }
}

function pintarFiltros() {
  const filtros = $("categorias");
  if (!filtros) return;
  filtros.replaceChildren();
  if (!estado.productos?.length) return;
  for (const categoria of [{ id: "", nombre: "Todos" }, ...estado.categorias]) {
    const filtro = boton(categoria.nombre, "btn btn-borde filtro");
    filtro.dataset.categoria = categoria.id;
    filtro.setAttribute("aria-pressed", String(String(categoria.id) === estado.categoria));
    filtros.append(filtro);
  }
}

function puntuacionProducto(id) {
  if (estado.valoraciones === null) return "Valoraciones no disponibles";
  const notas = estado.valoraciones.filter((v) => v.producto_id === id);
  if (!notas.length) return "Sin valoraciones";
  const media = notas.reduce((suma, v) => suma + v.estrellas, 0) / notas.length;
  return `★ ${decimal.format(media)} (${notas.length})`;
}

function rutaFoto(producto) {
  return producto.id >= 1 && producto.id <= 12
    ? `img/productos/${String(producto.id).padStart(2, "0")}.webp`
    : "img/apex.png";
}

function nombreCategoria(producto) {
  return estado.categorias.find((c) => c.id === producto.categoria_id)?.nombre ?? "Catálogo";
}

function tarjetaProducto(producto) {
  const tarjeta = $("plantilla-producto").content.cloneNode(true);
  const imagen = tarjeta.querySelector(".producto-imagen");
  const enlaceFoto = tarjeta.querySelector(".producto-foto");
  const titulo = tarjeta.querySelector(".producto-nombre");
  const enlaceFicha = `producto.html?id=${encodeURIComponent(producto.id)}`;

  imagen.src = rutaFoto(producto);
  imagen.alt = producto.nombre;
  enlaceFoto.href = titulo.href = enlaceFicha;
  enlaceFoto.setAttribute("aria-label", `Ver ficha de ${producto.nombre}`);
  titulo.textContent = producto.nombre;
  tarjeta.querySelector(".producto-categoria").textContent = nombreCategoria(producto);
  tarjeta.querySelector(".producto-descripcion").textContent = producto.descripcion;
  tarjeta.querySelector(".producto-precio").textContent = euros.format(producto.precio);
  tarjeta.querySelector(".producto-valoracion").textContent = puntuacionProducto(producto.id);

  const stock = tarjeta.querySelector(".producto-stock");
  stock.textContent = producto.stock > 0 ? `Stock: ${producto.stock}` : "Agotado";
  stock.classList.toggle("agotado", producto.stock === 0);
  const anadir = tarjeta.querySelector(".producto-anadir");
  anadir.disabled = producto.stock === 0 || !perfilOperable();
  anadir.setAttribute("aria-label", `Añadir ${producto.nombre}`);
  anadir.dataset.anadir = producto.id;
  anadir.addEventListener("click", () => cambiarCantidad(producto.id, 1, anadir));
  return tarjeta;
}

function textoBuscable(texto) {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function pintarCatalogo() {
  const contenedor = $("productos");
  if (!contenedor) return;
  const recuento = $("recuento");
  const visibles = (estado.productos ?? []).filter((p) => {
    const coincideCategoria = !estado.categoria || String(p.categoria_id) === estado.categoria;
    return coincideCategoria && textoBuscable(`${p.nombre} ${p.descripcion}`).includes(estado.busqueda);
  });

  contenedor.replaceChildren(...visibles.map(tarjetaProducto));
  recuento.textContent = estado.productos ? `${visibles.length} ${visibles.length === 1 ? "producto" : "productos"}` : "";
  if (visibles.length) return;
  let texto = estado.productos ? "No hay productos." : "Catálogo no disponible.";
  if (estado.busqueda && estado.productos?.length) texto = "No hay productos que coincidan con la búsqueda.";
  contenedor.append(elemento("p", "muted w-100", texto));
}

function pintarFicha() {
  const ficha = $("ficha-contenido");
  if (!ficha) return;
  const producto = estado.productos?.find((p) => String(p.id) === idFicha);
  ficha.hidden = !producto;
  const mensaje = $("estado-ficha");
  mensaje.hidden = Boolean(producto);
  if (!producto) {
    mensaje.textContent = estado.productos ? "Este producto no está disponible." : "La ficha no está disponible en este momento.";
    return;
  }

  document.title = `${producto.nombre} · Apex Moto`;
  $("ficha-ruta").textContent = producto.nombre;
  $("ficha-categoria").textContent = nombreCategoria(producto);
  $("ficha-nombre").textContent = producto.nombre;
  $("ficha-descripcion").textContent = producto.descripcion;
  $("ficha-nota").textContent = puntuacionProducto(producto.id);
  $("ficha-precio").textContent = euros.format(producto.precio);
  const foto = rutaFoto(producto);
  $("ficha-foto-enlace").href = foto;
  $("ficha-imagen").src = foto;
  $("ficha-imagen").alt = producto.nombre;

  const stock = $("ficha-stock");
  stock.textContent = producto.stock ? `En stock · ${producto.stock} ${producto.stock === 1 ? "unidad" : "unidades"}` : "Agotado";
  stock.classList.toggle("agotado", producto.stock === 0);
  const enCarrito = estado.carrito?.lineas.find((l) => l.producto_id === producto.id)?.cantidad ?? 0;
  $("ficha-en-carrito").textContent = enCarrito
    ? `En tu carrito: ${enCarrito}`
    : (cliente.value ? "" : "Selecciona un perfil para añadir el producto.");
  $("ficha-anadir").disabled = !producto.stock || !perfilOperable();

  const relacionados = estado.productos
    .filter((p) => p.categoria_id === producto.categoria_id && p.id !== producto.id).slice(0, 3);
  $("relacionados").hidden = !relacionados.length;
  $("productos-relacionados").replaceChildren(...relacionados.map(tarjetaProducto));
}

function perfilGuardado() {
  try {
    return sessionStorage.getItem(clavePerfil);
  } catch {
    return null;
  }
}

function pintarClientes() {
  cliente.replaceChildren();
  if (!estado.clientes.length) cliente.add(new Option("Sin perfiles", ""));
  for (const persona of estado.clientes) cliente.add(new Option(persona.nombre, persona.id));
  const guardado = perfilGuardado();
  if (estado.clientes.some((persona) => String(persona.id) === guardado)) cliente.value = guardado;
}

function perfilOperable() {
  return Boolean(cliente.value) && !estado.guardando && !estado.cargandoPerfil && estado.pedidos !== null;
}

function estadoCarritoCompleto(hayLineas) {
  $("estado-carrito").hidden = hayLineas;
  $("regreso-carrito").hidden = !hayLineas;
  if (hayLineas) return;

  const caja = $("estado-carrito");
  const titulo = $("estado-carrito-titulo");
  const texto = $("estado-carrito-texto");
  const enlace = $("estado-carrito-enlace");
  const reintentar = $("reintentar-carrito");
  caja.classList.remove("confirmado");
  texto.hidden = enlace.hidden = reintentar.hidden = true;

  if (estado.cargandoPerfil) {
    titulo.textContent = "Cargando carrito…";
  } else if (estado.compraConfirmada) {
    caja.classList.add("confirmado");
    titulo.textContent = "Pedido realizado";
    texto.textContent = "Ya puedes consultar la compra en Mis pedidos.";
    enlace.href = "./#pedidos";
    enlace.textContent = "Ver mis pedidos";
    texto.hidden = enlace.hidden = false;
  } else if (!cliente.value || estado.pedidos === null) {
    titulo.textContent = "No se ha podido cargar el carrito";
    reintentar.hidden = false;
  } else {
    titulo.textContent = "Tu carrito está vacío";
    texto.textContent = "Los productos que añadas desde el catálogo aparecerán aquí.";
    enlace.href = "./#catalogo";
    enlace.textContent = "Explorar catálogo";
    texto.hidden = enlace.hidden = false;
  }
}

function productoDelCarrito(producto, nombre, unidades, insuficiente) {
  const visual = elemento("div", "carrito-producto");
  const detalle = elemento("div", "carrito-info");
  if (producto) {
    const ruta = `producto.html?id=${encodeURIComponent(producto.id)}`;
    const miniatura = elemento("a", "carrito-miniatura");
    miniatura.href = ruta;
    miniatura.tabIndex = -1;
    miniatura.setAttribute("aria-label", `Ver ficha de ${nombre}`);
    const foto = elemento("img");
    foto.src = rutaFoto(producto);
    foto.alt = "";
    foto.width = foto.height = 108;
    foto.decoding = "async";
    miniatura.append(foto);
    const enlace = elemento("a", "carrito-nombre", nombre);
    enlace.href = ruta;
    const precio = elemento("span", "carrito-precio-unidad", `${euros.format(producto.precio)} por unidad`);
    let textoStock = `En stock · ${unidades} ${unidades === 1 ? "unidad" : "unidades"}`;
    if (insuficiente) textoStock = unidades ? `Solo quedan ${unidades} ${unidades === 1 ? "unidad" : "unidades"}` : "Agotado";
    const stock = elemento("span", "carrito-stock", textoStock);
    stock.classList.toggle("insuficiente", insuficiente);
    detalle.append(enlace, precio, stock);
    visual.append(miniatura);
  } else {
    detalle.append(elemento("strong", "carrito-nombre", nombre), elemento("span", "carrito-precio-unidad", "Precio y stock no disponibles"));
  }
  visual.append(detalle);
  return visual;
}

function pintarCarrito() {
  const contenedor = $("lineas-carrito");
  const lineas = estado.carrito?.lineas ?? [];
  const unidades = lineas.reduce((suma, l) => suma + l.cantidad, 0);
  $("unidades").textContent = unidades;
  if (!contenedor) return;

  const completo = Boolean($("estado-carrito"));
  const perfil = estado.clientes.find((c) => String(c.id) === cliente.value);
  $("perfil-carrito").textContent = perfil?.nombre ?? "";
  contenedor.replaceChildren();

  if (completo) {
    $("unidades-resumen").textContent = unidades;
    estadoCarritoCompleto(Boolean(lineas.length));
  } else if (!lineas.length) {
    const texto = estado.cargandoPerfil ? "Cargando carrito…" : "Tu carrito está vacío.";
    contenedor.append(elemento("p", "muted mb-0", texto));
  }

  let totalCentimos = 0;
  let preciosDisponibles = true;
  let revisarStock = false;

  for (const linea of lineas) {
    const producto = estado.productos?.find((p) => p.id === linea.producto_id);
    const nombre = producto?.nombre ?? `Producto #${linea.producto_id}`;
    const importe = producto ? Math.round(Number(producto.precio) * 100) * linea.cantidad : null;
    const insuficiente = producto && linea.cantidad > producto.stock;
    if (importe === null) preciosDisponibles = false;
    if (insuficiente) revisarStock = true;
    totalCentimos += importe ?? 0;

    const fila = completo ? elemento("li", "carrito-fila") : elemento("div", "linea");
    const cantidad = elemento("div", "cantidad");
    const menos = boton("−", "btn btn-borde control", `Quitar una unidad de ${nombre}`);
    const mas = boton("+", "btn btn-borde control", `Añadir una unidad de ${nombre}`);
    const quitar = completo
      ? boton("Eliminar", "carrito-eliminar", `Eliminar ${nombre} del carrito`)
      : boton("×", "btn btn-borde control quitar", `Eliminar ${nombre} del carrito`);

    menos.disabled = quitar.disabled = !perfilOperable();
    mas.disabled = !perfilOperable() || !producto || (completo && linea.cantidad >= producto.stock);
    for (const [control, cambio, accion] of [[menos, -1, "menos"], [mas, 1, "mas"], [quitar, null, "quitar"]]) {
      control.dataset.linea = `${accion}-${linea.producto_id}`;
      control.addEventListener("click", () => cambiarCantidad(linea.producto_id, cambio, control));
    }

    cantidad.append(menos, elemento("span", "", linea.cantidad), mas);
    const textoImporte = importe === null ? "—" : euros.format(importe / 100);
    if (completo) {
      const controles = elemento("div", "carrito-controles text-center");
      controles.append(cantidad, quitar);
      fila.append(
        productoDelCarrito(producto, nombre, producto?.stock, insuficiente),
        controles, elemento("strong", "carrito-importe", textoImporte)
      );
    } else {
      fila.append(elemento("strong", "linea-nombre", nombre), elemento("span", "linea-precio", textoImporte), cantidad, quitar);
    }
    contenedor.append(fila);
  }

  $("total-carrito").textContent = preciosDisponibles ? euros.format(totalCentimos / 100) : "—";
  if (completo) $("aviso-stock-carrito").hidden = !revisarStock;
  $("comprar").disabled = !lineas.length || !perfilOperable() || !preciosDisponibles || (completo && revisarStock);
}

function formularioValoracion(linea) {
  const anterior = estado.valoraciones?.find((v) =>
    v.producto_id === linea.producto_id && String(v.cliente_id) === cliente.value
  );
  const formulario = elemento("form", "d-flex gap-2 align-items-center");
  const select = elemento("select", "form-select estrellas");
  select.setAttribute("aria-label", `Estrellas para ${linea.nombre_producto}`);
  select.required = true;
  select.add(new Option("Estrellas", ""));
  for (let nota = 1; nota <= 5; nota++) {
    select.add(new Option(nota === 1 ? "1 estrella" : `${nota} estrellas`, nota));
  }
  select.value = anterior?.estrellas ?? "";
  const guardar = elemento("button", "btn btn-borde", anterior ? "Cambiar nota" : "Valorar");
  guardar.type = "submit";
  select.disabled = guardar.disabled = !perfilOperable() || estado.valoraciones === null;
  formulario.append(select, guardar);
  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    ejecutar("valorar_producto", {
      p_producto_id: linea.producto_id, p_estrellas: Number(select.value)
    }, () => "Valoración guardada.");
  });
  return formulario;
}

function pintarPedidos() {
  const contenedor = $("lista-pedidos");
  if (!contenedor) return;
  contenedor.replaceChildren();
  if (!estado.pedidos?.length) {
    let texto = "Todavía no has hecho ningún pedido.";
    if (estado.cargandoPerfil) texto = "Cargando pedidos…";
    else if (!cliente.value) texto = "Selecciona un perfil para ver sus pedidos.";
    else if (estado.pedidos === null) texto = "No se han podido consultar los pedidos.";
    contenedor.append(elemento("p", "muted", texto));
    return;
  }

  for (const pedido of estado.pedidos) {
    const articulo = elemento("article", "pedido");
    const cabecera = elemento("div", "d-flex flex-wrap justify-content-between align-items-center gap-2");
    const datos = elemento("div");
    const fecha = elemento("time", "", fechaHora.format(new Date(pedido.comprado_en)));
    fecha.dateTime = pedido.comprado_en;
    datos.append(elemento("h3", "", `Pedido #${pedido.id}`), fecha);

    const total = pedido.lineas.reduce((suma, l) =>
      suma + Math.round(Number(l.precio_unitario) * 100) * l.cantidad, 0);
    const acciones = elemento("div", "d-flex align-items-center flex-wrap gap-3");
    const repetir = boton("Repetir pedido", "btn btn-borde", `Repetir pedido #${pedido.id}`);
    repetir.disabled = !perfilOperable();
    repetir.addEventListener("click", () => ejecutar("repetir_pedido", {
      p_pedido_id: pedido.id
    }, mensajeRepetir));

    acciones.append(elemento("span", "pedido-precio", euros.format(total / 100)), repetir);
    cabecera.append(datos, acciones);
    const lista = elemento("ul", "pedido-lista");
    for (const linea of pedido.lineas) {
      const item = elemento("li", "pedido-linea d-flex flex-wrap justify-content-between align-items-center gap-2");
      const detalle = elemento("span", "", `${linea.cantidad} × ${linea.nombre_producto} · ${euros.format(linea.precio_unitario)} / ud.`);
      item.append(detalle, formularioValoracion(linea));
      lista.append(item);
    }
    articulo.append(cabecera, lista);
    contenedor.append(articulo);
  }
}

function mensajeRepetir(resultado) {
  const total = resultado.anadidas;
  const texto = total === 1 ? "Se añadió 1 unidad al carrito." : `Se añadieron ${total} unidades al carrito.`;
  if (!resultado.faltan.length) return texto;
  const faltan = resultado.faltan.map((linea) => `${linea.nombre}: ${linea.cantidad}`).join(", ");
  return { texto: `${total ? texto : "No se añadió ninguna unidad."} Stock insuficiente. Faltan ${faltan}.`, tipo: "warning" };
}

function pintar() {
  cliente.disabled = !estado.clientes.length || estado.guardando || estado.cargandoPerfil;
  pintarCatalogo();
  pintarCarrito();
  pintarPedidos();
  pintarFicha();
}

async function cargarPerfil() {
  estado.carrito = null;
  estado.pedidos = null;
  if (!cliente.value) return;

  const campos = "id,estado,comprado_en,lineas:carrito_productos(producto_id,cantidad,precio_unitario,nombre_producto)";
  const carritos = await cargarLista(
    `carritos?select=${campos}&cliente_id=eq.${cliente.value}&order=comprado_en.desc.nullslast,id.desc`,
    "aviso-carrito", "No se ha podido cargar el carrito y los pedidos."
  );
  if (carritos === null) return;
  estado.carrito = carritos.find((c) => c.estado === "activo") ?? null;
  estado.pedidos = carritos.filter((c) => c.estado === "comprado");
}

async function cargarProductos(conservarAnteriores = false) {
  const consulta = ++ultimaConsultaProductos;
  const productos = await cargarLista(
    "productos?select=id,categoria_id,nombre,descripcion,precio,stock&order=id",
    "aviso-catalogo", "No se ha podido actualizar el catálogo."
  );
  if (consulta !== ultimaConsultaProductos || (productos === null && conservarAnteriores)) return false;
  const cambios = JSON.stringify(estado.productos) !== JSON.stringify(productos);
  estado.productos = productos;
  return cambios;
}

async function refrescarStock() {
  if (document.hidden || consultandoStock || estado.guardando || estado.cargandoPerfil) return;
  consultandoStock = true;
  try {
    if (await cargarProductos(true)) {
      pintarFiltros();
      pintarCatalogo();
      pintarFicha();
      if ($("estado-carrito")) {
        const control = document.activeElement?.dataset.linea;
        pintarCarrito();
        if (control) document.querySelector(`[data-linea="${control}"]`)?.focus({ preventScroll: true });
      }
    }
  } catch (error) {
    mostrarError("aviso-catalogo", "No se ha podido actualizar el stock.", error);
  } finally {
    consultandoStock = false;
  }
}

async function cargarValoraciones() {
  estado.valoraciones = await cargarLista(
    "valoraciones?select=cliente_id,producto_id,estrellas", "aviso-valoraciones", "No se han podido cargar las valoraciones."
  );
}

async function ejecutar(nombre, datos, confirmacion, selectorFoco) {
  if (!perfilOperable()) return;
  estado.guardando = true;
  aviso("aviso-operacion");
  aviso("aviso-conexion");
  pintar();

  try {
    const resultado = await rpc(nombre, { p_cliente_id: Number(cliente.value), ...datos });
    if (confirmacion) {
      const mensaje = confirmacion(resultado);
      aviso("aviso-operacion", mensaje.texto ?? mensaje, mensaje.tipo ?? "success");
    }

    const consultas = [cargarPerfil()];
    if (nombre === "comprar_carrito") consultas.push(cargarProductos(true));
    if (nombre === "valorar_producto") consultas.push(cargarValoraciones());
    await Promise.all(consultas);
  } catch (error) {
    mostrarError("aviso-operacion", "No se pudo completar la operación.", error);
    if (error instanceof ErrorTienda && error.message.startsWith("Solo quedan")) await cargarProductos(true);
  } finally {
    estado.guardando = false;
    pintar();
    if (selectorFoco) document.querySelector(selectorFoco)?.focus({ preventScroll: true });
  }
}

function cambiarCantidad(id, variacion, control) {
  const selector = control.dataset.linea
    ? `[data-linea="${control.dataset.linea}"]`
    : `[data-anadir="${id}"]`;
  return ejecutar("cambiar_carrito", { p_producto_id: id, p_variacion: variacion }, null, selector);
}

$("categorias")?.addEventListener("click", (evento) => {
  const filtro = evento.target.closest("[data-categoria]");
  if (!filtro) return;
  estado.categoria = filtro.dataset.categoria;
  for (const botonFiltro of $("categorias").children) {
    botonFiltro.setAttribute("aria-pressed", String(botonFiltro === filtro));
  }
  pintarCatalogo();
});

$("buscar")?.addEventListener("input", (evento) => {
  estado.busqueda = textoBuscable(evento.target.value.trim());
  pintarCatalogo();
});

cliente.addEventListener("change", () => {
  try {
    sessionStorage.setItem(clavePerfil, cliente.value);
  } catch {
    // El selector sigue funcionando si el navegador bloquea el almacenamiento.
  }

  estado.compraConfirmada = false;
  actualizarPerfil();
});

$("reintentar-carrito")?.addEventListener("click", async () => {
  if (!estado.clientes.length) {
    location.reload();
    return;
  }
  await actualizarPerfil();
  await refrescarStock();
});

async function actualizarPerfil() {
  aviso("aviso-operacion");
  aviso("aviso-conexion");
  estado.cargandoPerfil = true;
  const carga = cargarPerfil();
  pintar();
  try {
    await carga;
  } catch (error) {
    mostrarError("aviso-carrito", "No se ha podido cargar el perfil.", error);
  } finally {
    estado.cargandoPerfil = false;
    pintar();
  }
}

$("comprar")?.addEventListener("click", () => {
  if (!estado.carrito) return;
  const enCarritoCompleto = Boolean($("estado-carrito"));
  ejecutar("comprar_carrito", { p_carrito_id: estado.carrito.id }, () => {
    estado.compraConfirmada = enCarritoCompleto;
    return "Compra realizada. Puedes verla en Mis pedidos.";
  }, enCarritoCompleto ? "#estado-carrito-titulo" : undefined);
});

$("ficha-anadir")?.addEventListener("click", () => {
  const producto = estado.productos?.find((p) => String(p.id) === idFicha);
  if (!producto) return;
  ejecutar("cambiar_carrito", { p_producto_id: producto.id, p_variacion: 1 },
    () => "Producto añadido al carrito.", "#ficha-anadir");
});

async function iniciar() {
  const [clientes, categorias] = await Promise.all([
    cargarLista("clientes?select=id,nombre&order=id", "aviso-clientes", "No se han podido cargar los clientes."),
    $("estado-carrito") ? [] : cargarLista("categorias?order=id", "aviso-catalogo", "No se han podido cargar las categorías."),
    cargarProductos(),
    $("aviso-valoraciones") && cargarValoraciones()
  ]);
  estado.clientes = clientes ?? [];
  estado.categorias = categorias ?? [];
  if (clientes?.length === 0) aviso("aviso-clientes", "No hay clientes disponibles.", "warning");
  pintarClientes();
  pintarFiltros();
  await cargarPerfil();
  estado.cargandoPerfil = false;
  pintar();
  document.addEventListener("visibilitychange", refrescarStock);
  window.addEventListener("pageshow", async (evento) => {
    if (!evento.persisted) return;
    const perfil = perfilGuardado();
    if (perfil && perfil !== cliente.value && estado.clientes.some((persona) => String(persona.id) === perfil)) {
      cliente.value = perfil;
      estado.compraConfirmada = false;
    }
    await actualizarPerfil();
    await refrescarStock();
  });
  setInterval(refrescarStock, 60_000);
}

iniciar().catch((error) => {
  estado.cargandoPerfil = false;
  mostrarError("aviso-conexion", "No se ha podido abrir la tienda.", error);
  pintar();
});
