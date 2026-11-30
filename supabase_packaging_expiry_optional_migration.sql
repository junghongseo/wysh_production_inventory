-- 부자재(용기·스티커·박스 등)는 소비기한이 없으므로 로트의 소비기한을 비워 둘 수 있게 한다.
-- 원재료의 소비기한 필수 여부는 앱(validateReceipt·validateOpening)에서 검사한다.
ALTER TABLE public.material_lots ALTER COLUMN expiry_date DROP NOT NULL;

-- 되돌리기 (소비기한 없는 로트가 없을 때만):
-- ALTER TABLE public.material_lots ALTER COLUMN expiry_date SET NOT NULL;
