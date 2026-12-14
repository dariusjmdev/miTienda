-- Apex Moto · ampliación. Ejecutar una vez, después de tienda.sql.
begin;

alter table public.carritos add column comprado_en timestamptz;
alter table public.carrito_productos
    add column precio_unitario numeric(10,2) check (precio_unitario >= 0),
    add column nombre_producto text,
    add constraint datos_compra_en_pareja
        check ((precio_unitario is null) = (nombre_producto is null));

-- La compra inicial de Mario ya tiene su fecha histórica en creado_en.
-- Para sus líneas de ejemplo, los precios originales son los del catálogo inicial.
update public.carritos set comprado_en = creado_en where estado = 'comprado';
update public.carrito_productos l
set precio_unitario = p.precio, nombre_producto = p.nombre
from public.productos p, public.carritos c
where l.producto_id = p.id and l.carrito_id = c.id and c.estado = 'comprado';

alter table public.carritos add constraint fecha_segun_estado
    check ((estado = 'comprado') = (comprado_en is not null));

create table public.valoraciones (
    cliente_id bigint references public.clientes (id),
    producto_id bigint references public.productos (id),
    estrellas smallint not null check (estrellas between 1 and 5),
    primary key (cliente_id, producto_id)
);

alter table public.valoraciones enable row level security;
revoke all on public.valoraciones from public, anon, authenticated;
grant select on public.valoraciones to anon;
create policy leer_valoraciones_demo on public.valoraciones
    for select to anon using (
        exists (select 1 from public.clientes c where c.id = cliente_id)
    );

-- Solo las funciones públicas de abajo pueden cambiar datos desde el navegador.
-- El bloqueo de la fila del cliente serializa las operaciones de su carrito.
create schema if not exists mitienda_privado;
revoke all on schema mitienda_privado from public, anon, authenticated;
create function mitienda_privado.bloquear_cliente(p_cliente_id bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
    perform 1 from public.clientes
    where id = p_cliente_id and es_demo
    for update;

    if not found then
        raise exception 'Selecciona un perfil de demostración válido.';
    end if;
end;
$$;

create function public.cambiar_carrito(
    p_cliente_id bigint, p_producto_id bigint, p_variacion integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_carrito bigint;
    v_stock integer;
    v_actual integer;
    v_nueva integer;
begin
    if p_variacion is not null and p_variacion not in (-1, 1) then
        raise exception 'La variación debe ser de una unidad.';
    end if;

    perform mitienda_privado.bloquear_cliente(p_cliente_id);
    select stock into v_stock from public.productos where id = p_producto_id for update;
    if not found then
        raise exception 'El producto no está disponible.';
    end if;

    select id into v_carrito from public.carritos
    where cliente_id = p_cliente_id and estado = 'activo';

    select cantidad into v_actual from public.carrito_productos
    where carrito_id = v_carrito and producto_id = p_producto_id;

    v_actual := coalesce(v_actual, 0);
    v_nueva := greatest(0, v_actual + coalesce(p_variacion, -v_actual));

    if v_nueva = 0 then
        delete from public.carrito_productos
        where carrito_id = v_carrito and producto_id = p_producto_id;
        return;
    end if;

    if p_variacion > 0 and v_nueva > v_stock then
        raise exception 'Solo quedan % unidades', v_stock;
    end if;

    if v_carrito is null then
        insert into public.carritos (cliente_id)
        values (p_cliente_id) returning id into v_carrito;
    end if;

    insert into public.carrito_productos (carrito_id, producto_id, cantidad)
    values (v_carrito, p_producto_id, v_nueva)
    on conflict (carrito_id, producto_id)
    do update set cantidad = excluded.cantidad;
end;
$$;

create function public.comprar_carrito(p_cliente_id bigint, p_carrito_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_falta record;
begin
    perform mitienda_privado.bloquear_cliente(p_cliente_id);

    if not exists (
        select 1 from public.carritos
        where id = p_carrito_id and cliente_id = p_cliente_id and estado = 'activo'
    ) then
        raise exception 'Este carrito ya no está activo. Actualiza la tienda.';
    end if;

    -- Bloquear por ID evita que dos compras descuenten las mismas unidades.
    perform p.id from public.productos p
    join public.carrito_productos l on l.producto_id = p.id
    where l.carrito_id = p_carrito_id order by p.id for update of p;

    if not found then
        raise exception 'El carrito está vacío.';
    end if;

    select p.nombre, p.stock into v_falta
    from public.carrito_productos l
    join public.productos p on p.id = l.producto_id
    where l.carrito_id = p_carrito_id and l.cantidad > p.stock limit 1;

    if found then
        raise exception 'Solo quedan % unidades de %. Revisa el carrito.',
            v_falta.stock, v_falta.nombre;
    end if;

    update public.carrito_productos l
    set precio_unitario = p.precio, nombre_producto = p.nombre
    from public.productos p
    where l.carrito_id = p_carrito_id and l.producto_id = p.id;

    update public.productos p set stock = p.stock - l.cantidad
    from public.carrito_productos l
    where l.carrito_id = p_carrito_id and l.producto_id = p.id;

    update public.carritos set estado = 'comprado', comprado_en = now()
    where id = p_carrito_id;
    return p_carrito_id;
end;
$$;

create function public.repetir_pedido(p_cliente_id bigint, p_pedido_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_carrito bigint;
    v_linea record;
    v_a_sumar integer;
    v_anadidas bigint := 0;
    v_faltan jsonb := '[]'::jsonb;
begin
    perform mitienda_privado.bloquear_cliente(p_cliente_id);

    if not exists (
        select 1 from public.carritos
        where id = p_pedido_id and cliente_id = p_cliente_id and estado = 'comprado'
    ) then
        raise exception 'Ese pedido no pertenece al perfil seleccionado.';
    end if;

    select id into v_carrito from public.carritos
    where cliente_id = p_cliente_id and estado = 'activo';

    for v_linea in
        select p.id, p.nombre, p.stock, anterior.cantidad as pedidas,
               coalesce(actual.cantidad, 0) as en_carrito
        from public.carrito_productos anterior
        join public.productos p on p.id = anterior.producto_id
        left join public.carrito_productos actual
          on actual.carrito_id = v_carrito and actual.producto_id = p.id
        where anterior.carrito_id = p_pedido_id
        order by p.id for update of p
    loop
        v_a_sumar := least(v_linea.pedidas, greatest(0, v_linea.stock - v_linea.en_carrito));
        if v_a_sumar < v_linea.pedidas then
            v_faltan := v_faltan || jsonb_build_array(jsonb_build_object(
                'nombre', v_linea.nombre, 'cantidad', v_linea.pedidas - v_a_sumar
            ));
        end if;

        if v_a_sumar > 0 then
            if v_carrito is null then
                insert into public.carritos (cliente_id)
                values (p_cliente_id) returning id into v_carrito;
            end if;

            insert into public.carrito_productos (carrito_id, producto_id, cantidad)
            values (v_carrito, v_linea.id, v_linea.en_carrito + v_a_sumar)
            on conflict (carrito_id, producto_id)
            do update set cantidad = excluded.cantidad;

            v_anadidas := v_anadidas + v_a_sumar;
        end if;
    end loop;

    return jsonb_build_object('anadidas', v_anadidas, 'faltan', v_faltan);
end;
$$;

create function public.valorar_producto(
    p_cliente_id bigint, p_producto_id bigint, p_estrellas integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform mitienda_privado.bloquear_cliente(p_cliente_id);

    if p_estrellas is null or p_estrellas not between 1 and 5 then
        raise exception 'Elige una valoración de 1 a 5 estrellas.';
    end if;

    if not exists (
        select 1 from public.carritos c
        join public.carrito_productos l on l.carrito_id = c.id
        where c.cliente_id = p_cliente_id and c.estado = 'comprado'
          and l.producto_id = p_producto_id
    ) then
        raise exception 'Solo puedes valorar productos que hayas comprado.';
    end if;

    insert into public.valoraciones (cliente_id, producto_id, estrellas)
    values (p_cliente_id, p_producto_id, p_estrellas)
    on conflict (cliente_id, producto_id) do update set estrellas = excluded.estrellas;
end;
$$;

revoke execute on function mitienda_privado.bloquear_cliente(bigint)
    from public, anon, authenticated;

revoke execute on function public.cambiar_carrito(bigint, bigint, integer),
    public.comprar_carrito(bigint, bigint), public.repetir_pedido(bigint, bigint),
    public.valorar_producto(bigint, bigint, integer)
    from public, anon, authenticated;

grant execute on function public.cambiar_carrito(bigint, bigint, integer),
    public.comprar_carrito(bigint, bigint), public.repetir_pedido(bigint, bigint),
    public.valorar_producto(bigint, bigint, integer)
    to anon;

notify pgrst, 'reload schema';
commit;
