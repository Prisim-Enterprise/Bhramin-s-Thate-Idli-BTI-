-- POS phase 4: app orders (Swiggy, Zomato, Rapido) and discounts.
-- channel: where the order came from; counter bills are paid at the counter, app orders are paid to the app.
-- discount: what the discount took off the taxable value, in paise ("taxable" is already after it).
-- Bills from before these columns existed are counter bills without a discount, so the defaults are right for them.
ALTER TABLE pos_bills ADD COLUMN channel TEXT NOT NULL DEFAULT 'counter';
ALTER TABLE pos_bills ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;
