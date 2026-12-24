CREATE OR REPLACE FUNCTION private.academic_year_grade_value(p_data jsonb, p_key text)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_text text;
  v_value numeric;
begin
  v_text := nullif(trim(coalesce(p_data->>p_key,'')),'');
  if v_text is null then return null; end if;
  if v_text !~ '^-?[0-9]+([.,][0-9]+)?$' then
    raise exception 'Classificação inválida no campo %: %.',p_key,v_text;
  end if;
  v_value := replace(v_text,',','.')::numeric;
  if v_value < 0 or v_value > 20 then
    raise exception 'Classificação fora do intervalo 0–20 no campo %: %.',p_key,v_text;
  end if;
  return v_value;
end;
$function$
