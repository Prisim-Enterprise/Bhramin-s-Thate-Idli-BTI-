-- BTI's outlets and modules, kept with the hotel so the Control Panel can show and change them.
-- BTI has every module (src/hotelModules.ts). Run once; it leaves a hotel that already has outlets alone.
UPDATE hotels
SET data = json_set(data,
      '$.outlets', json('[{"id":"CK","name":"Central Kitchen"},{"id":"B1","name":"Chandra Layout"},{"id":"B2","name":"Kodigehalli"},{"id":"B3","name":"Karle Tech Park"},{"id":"B4","name":"Malleshwaram"},{"id":"B5","name":"Rajajinagar Metro"},{"id":"B6","name":"Sahakaranagar"},{"id":"B7","name":"Sultan Palya"},{"id":"B8","name":"Vidyaranyapura"},{"id":"B9","name":"Vyalikaval"}]'),
      '$.modules', json('["accounting","sales","expenses","purchases","billreading","kitchen","aggregators","payroll","pos","gst"]'))
WHERE id = 'bti' AND json_extract(data, '$.outlets') IS NULL;
