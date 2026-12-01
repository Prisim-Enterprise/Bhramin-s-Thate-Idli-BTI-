-- POS parcel (container) charges: the containers' share of each bill's taxable value, in paise.
-- Already inside "taxable" (GST is worked out on food + containers); kept apart so the books can show Container Charges.
-- Bills from before this column existed had no containers, so 0 is right for them.
ALTER TABLE pos_bills ADD COLUMN container INTEGER NOT NULL DEFAULT 0;
