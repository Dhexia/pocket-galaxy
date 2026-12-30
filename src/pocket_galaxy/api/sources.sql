-- The rows of the measurements, whose parallax is already without its bias. distance follows rules.sql.
CREATE VIEW sources AS
SELECT *, if(known, 1000 / greatest(0.001, parallax), NULL)::FLOAT AS distance
FROM read_parquet({files});
