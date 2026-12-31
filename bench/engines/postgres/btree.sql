-- Eight processes share this memory to sort the keys, and write the rest of them on the disk.
SET LOCAL max_parallel_maintenance_workers = 7;
SET LOCAL maintenance_work_mem = '2GB';
CREATE INDEX sources_{column} ON sources USING btree ({column});
