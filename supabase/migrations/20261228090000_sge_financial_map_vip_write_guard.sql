BEGIN;

-- Os registos do Mapa Financeiro vivem em public.cfg para reutilizar
-- a sincronização Local-First existente. A leitura continua disponível aos
-- funcionários activos (necessária para filtrar as pautas dos professores),
-- mas qualquer escrita/eliminaçao destes registos fica reservada ao Admin VIP.
DROP POLICY IF EXISTS cfg_financial_map_vip_insert ON public.cfg;
DROP POLICY IF EXISTS cfg_financial_map_vip_update ON public.cfg;
DROP POLICY IF EXISTS cfg_financial_map_vip_delete ON public.cfg;

CREATE POLICY cfg_financial_map_vip_insert
  ON public.cfg
  AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (
    left(id, 16) <> 'mapa_financeiro_'
    OR private.is_admin_vip()
  );

CREATE POLICY cfg_financial_map_vip_update
  ON public.cfg
  AS RESTRICTIVE
  FOR UPDATE TO authenticated
  USING (
    left(id, 16) <> 'mapa_financeiro_'
    OR private.is_admin_vip()
  )
  WITH CHECK (
    left(id, 16) <> 'mapa_financeiro_'
    OR private.is_admin_vip()
  );

CREATE POLICY cfg_financial_map_vip_delete
  ON public.cfg
  AS RESTRICTIVE
  FOR DELETE TO authenticated
  USING (
    left(id, 16) <> 'mapa_financeiro_'
    OR private.is_admin_vip()
  );

COMMIT;
