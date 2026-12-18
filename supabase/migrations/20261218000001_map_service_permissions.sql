-- Map access is mediated by the authenticated interactive-map Edge Function.
grant select, insert, update, delete on table public.map_categories, public.map_waypoints to service_role;
