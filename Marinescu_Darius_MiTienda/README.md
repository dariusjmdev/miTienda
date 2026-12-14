# Apex Moto · MiTienda

Práctica de Desarrollo Web en Entorno Cliente, 2.º DAW.  
Darius Joanito Marinescu · IES Juan García Valdemora.

## Arranque

1. Crea un proyecto de Supabase con la **Data API** activada y el esquema `public` expuesto.
2. En **SQL Editor**, ejecuta primero `bd/tienda.sql` y luego `bd/cambios.sql`. Ejecuta cada archivo completo una vez. El primero monta la base con 4 categorías, 12 productos, 4 clientes, 2 carritos y 4 líneas. El segundo conserva esos datos y añade pedidos y valoraciones.
3. En **Connect**, copia la URL del proyecto y la clave **Publishable key** (`sb_publishable_…`). Ponlas en las dos constantes de `cliente/app.js`.
4. Abre `cliente/index.html` con Live Server. El catálogo, los perfiles y las compras se cargan con `fetch` desde la Data API de Supabase.

Los productos son un catálogo propio para clase y los perfiles son ficticios. El selector sirve para simular distintos clientes con el rol `anon`, igual que en la práctica. Los visitantes de la demo comparten su estado. Las tablas tienen RLS, los correos quedan fuera de la API y las escrituras pasan por funciones SQL que comprueban el perfil de demostración y las reglas de cada operación.

## Comprobaciones para la defensa

| Acción | Resultado esperado con los datos iniciales |
|---|---|
| Entra con Lucía | Dos líneas y tres unidades en el carrito. Total de 54,70 €. |
| Compra el carrito de Lucía | El pedido aparece con fecha y hora y total de 54,70 €. El carrito se vacía y el stock baja. En Table Editor se ve el carrito como `comprado`. |
| Cambia a Mario | Pedido previo de un Caballete trasero Race y tres Limpiadores de cadena, por 109,75 €. |
| Repite el pedido de Mario | Se añaden al carrito las cuatro unidades posibles, sin sustituir el contenido anterior. |
| Fija el stock del limpiador en 1 antes de repetir con carrito vacío | Se añaden un caballete y un limpiador. Se avisa de las dos unidades que faltan. Restaura el stock tras la prueba. |
| Valora el caballete de Mario con 4 y luego con 5 | El catálogo pasa de «★ 4,0 (1)» a «★ 5,0 (1)». |
| Cambia a Ana | Aparece «Todavía no has hecho ningún pedido». |
| Cambia el precio de un producto que ya se compró | El catálogo muestra el precio nuevo; el pedido conserva el de compra. |

Para revisar errores, prueba una clave alterada, desconecta la red desde **F12 → Network → Offline**, o suspende temporalmente los permisos o políticas indicados abajo. Recarga para provocar el error y restaura el valor al terminar. En el navegador comprueba que la página conserva su estructura y que no aparecen excepciones `Uncaught` en la consola.

| Error | Cambio temporal | Restauración |
|---|---|---|
| Sin permiso de clientes | `revoke select (id, nombre) on public.clientes from anon;` | `grant select (id, nombre) on public.clientes to anon;` |
| Catálogo sin filas por RLS | `alter policy leer_productos on public.productos using (false);` | `alter policy leer_productos on public.productos using (true);` |

## Decisiones del modelo

- Un carrito pasa de activo a comprado. Conserva sus líneas y registra fecha, nombre y precio de cada producto. Para el pedido inicial de Mario, la fecha y los precios se toman de los datos iniciales.
- La repetición suma unidades al carrito activo hasta el stock disponible. Comprar comprueba de nuevo el stock y lo descuenta en la misma transacción.
- Cada valoración tiene como clave la pareja cliente y producto. La base comprueba que el cliente tenga una compra previa de ese producto.

## Entrega en GitHub Pages

Sube el contenido de esta carpeta a la raíz del repositorio `mitienda`. En **Settings → Pages**, publica la rama `main` desde `/ (root)`. Abre `https://TU-USUARIO.github.io/mitienda/cliente/` y comprueba la conexión. Los documentos quedan en [er.pdf](er.pdf), [caso-de-uso.pdf](caso-de-uso.pdf) y [bd/cambios.sql](bd/cambios.sql) en la raíz correspondiente. Mantén activo el proyecto de Supabase hasta recibir la nota.

Foto de portada: [Yamaha YZF-R125 2025, de AVMOTO](https://commons.wikimedia.org/wiki/File:Yamaha_YZF-R125_2025.jpg), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Copia redimensionada y convertida a WebP, con recorte visual en la página, bajo la misma licencia.
