
-- Synthetic minimal schema for isolated PostgreSQL 17 CI, never run on real hotel DB.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE TABLE room_categories(slug varchar PRIMARY KEY,capacity int,bed_description text,is_active bool);
CREATE TABLE rooms(id int PRIMARY KEY,name text,description text,capacity int,price_per_night numeric,status varchar,main_image_url text,room_number varchar,view_type text,floor_label varchar,floor_number int,room_type varchar,category_slug varchar REFERENCES room_categories(slug),amenities jsonb,display_order int);
CREATE TABLE customers(id serial PRIMARY KEY,full_name varchar NOT NULL,phone varchar NOT NULL);
CREATE TABLE availability_interests(id bigint PRIMARY KEY,status text,channel text,notify_status text,updated_at timestamptz);
CREATE TABLE bookings(id serial PRIMARY KEY,customer_id int REFERENCES customers(id),room_id int NOT NULL REFERENCES rooms(id),category_slug varchar REFERENCES room_categories(slug),check_in date NOT NULL,check_out date NOT NULL CHECK(check_out>check_in),guests_count int,nights int,total_amount numeric,unit_price numeric,status varchar,source varchar,special_requests text,booking_intent_id uuid UNIQUE,booking_code varchar,updated_at timestamp DEFAULT now());
CREATE TABLE blocked_slots(id serial PRIMARY KEY,room_id int REFERENCES rooms(id),blocked_date date,blocked_time time,block_type varchar);
INSERT INTO room_categories VALUES('matrimonial',2,'1 cama de 2 plazas',true);
INSERT INTO rooms(id,name,capacity,price_per_night,status,room_number,category_slug,display_order) VALUES(1,'Test 1',2,120,'active','101','matrimonial',1),(2,'Test 2',2,120,'active','102','matrimonial',2);
INSERT INTO availability_interests VALUES(1,'new','whatsapp','pending',now());
