-- Easy DMS MySQL Database Export (dms_db)
-- Structure + Initial Seed Data (roles, django_content_type, auth_permission, django_migrations)
SET FOREIGN_KEY_CHECKS=0;

DROP TABLE IF EXISTS `audit_logs`;
CREATE TABLE `audit_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `date` date NOT NULL,
  `user_name` varchar(150) NOT NULL,
  `role_name` varchar(100) NOT NULL,
  `action` varchar(120) NOT NULL,
  `details` longtext NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `company_id` int NOT NULL,
  `user_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `audit_logs_company_id_b40e41da_fk_companies_id` (`company_id`),
  KEY `audit_logs_user_id_752b0e2b_fk_users_id` (`user_id`),
  CONSTRAINT `audit_logs_company_id_b40e41da_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `audit_logs_user_id_752b0e2b_fk_users_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `auth_group`;
CREATE TABLE `auth_group` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `auth_group_permissions`;
CREATE TABLE `auth_group_permissions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `group_id` int NOT NULL,
  `permission_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_group_permissions_group_id_permission_id_0cd325b0_uniq` (`group_id`,`permission_id`),
  KEY `auth_group_permissio_permission_id_84c5c92e_fk_auth_perm` (`permission_id`),
  CONSTRAINT `auth_group_permissio_permission_id_84c5c92e_fk_auth_perm` FOREIGN KEY (`permission_id`) REFERENCES `auth_permission` (`id`),
  CONSTRAINT `auth_group_permissions_group_id_b120cbf9_fk_auth_group_id` FOREIGN KEY (`group_id`) REFERENCES `auth_group` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `auth_permission`;
CREATE TABLE `auth_permission` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `content_type_id` int NOT NULL,
  `codename` varchar(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_permission_content_type_id_codename_01ab375a_uniq` (`content_type_id`,`codename`),
  CONSTRAINT `auth_permission_content_type_id_2f476e4b_fk_django_co` FOREIGN KEY (`content_type_id`) REFERENCES `django_content_type` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=109 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `batches`;
CREATE TABLE `batches` (
  `id` int NOT NULL AUTO_INCREMENT,
  `batch_no` varchar(80) NOT NULL,
  `expiry` date NOT NULL,
  `qty` int unsigned NOT NULL,
  `product_id` int NOT NULL,
  `warehouse_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_batch_wh_prod_no` (`warehouse_id`,`product_id`,`batch_no`),
  KEY `batches_product_id_c6755f67_fk_products_id` (`product_id`),
  CONSTRAINT `batches_product_id_c6755f67_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `batches_warehouse_id_d33cb92f_fk_warehouses_id` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses` (`id`),
  CONSTRAINT `batches_chk_1` CHECK ((`qty` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `beats`;
CREATE TABLE `beats` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `route` varchar(255) NOT NULL,
  `company_id` int NOT NULL,
  `salesman_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `beats_company_id_9ff6fbe1_fk_companies_id` (`company_id`),
  KEY `beats_salesman_id_bdd24440_fk_users_id` (`salesman_id`),
  CONSTRAINT `beats_company_id_9ff6fbe1_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `beats_salesman_id_bdd24440_fk_users_id` FOREIGN KEY (`salesman_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `categories`;
CREATE TABLE `categories` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `brand_id` varchar(50) NOT NULL,
  `company_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_cat_company_name` (`company_id`,`name`),
  CONSTRAINT `categories_company_id_a54db8fb_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `claims`;
CREATE TABLE `claims` (
  `id` int NOT NULL AUTO_INCREMENT,
  `type` varchar(20) NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `date` date NOT NULL,
  `status` varchar(20) NOT NULL,
  `reason` longtext NOT NULL,
  `proof` varchar(255) NOT NULL,
  `distributor_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `claims_distributor_id_659ab5ee_fk_distributors_id` (`distributor_id`),
  CONSTRAINT `claims_distributor_id_659ab5ee_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `companies`;
CREATE TABLE `companies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `code` varchar(40) NOT NULL,
  `gst_no` varchar(30) NOT NULL,
  `address` longtext,
  `phone` varchar(20) NOT NULL,
  `invoice_prefix` varchar(20) NOT NULL,
  `order_prefix` varchar(20) NOT NULL,
  `default_credit_days` int unsigned NOT NULL,
  `status` varchar(20) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`),
  CONSTRAINT `companies_chk_1` CHECK ((`default_credit_days` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `credit_notes`;
CREATE TABLE `credit_notes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `note_no` varchar(60) NOT NULL,
  `party_name` varchar(200) NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `date` date NOT NULL,
  `reason` longtext NOT NULL,
  `claim_id` int DEFAULT NULL,
  `company_id` int NOT NULL,
  `distributor_id` int NOT NULL,
  `invoice_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_cn_company_no` (`company_id`,`note_no`),
  KEY `credit_notes_claim_id_be67eb86_fk_claims_id` (`claim_id`),
  KEY `credit_notes_distributor_id_abb3b21a_fk_distributors_id` (`distributor_id`),
  KEY `credit_notes_invoice_id_e172c115_fk_invoices_id` (`invoice_id`),
  CONSTRAINT `credit_notes_claim_id_be67eb86_fk_claims_id` FOREIGN KEY (`claim_id`) REFERENCES `claims` (`id`),
  CONSTRAINT `credit_notes_company_id_26d3afee_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `credit_notes_distributor_id_abb3b21a_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `credit_notes_invoice_id_e172c115_fk_invoices_id` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `dispatches`;
CREATE TABLE `dispatches` (
  `id` int NOT NULL AUTO_INCREMENT,
  `retailer_name` varchar(200) NOT NULL,
  `address` longtext NOT NULL,
  `phone` varchar(20) NOT NULL,
  `vehicle` varchar(80) NOT NULL,
  `status` varchar(30) NOT NULL,
  `pod_note` varchar(255) NOT NULL,
  `delivered_at` date DEFAULT NULL,
  `driver_id` int DEFAULT NULL,
  `invoice_id` int NOT NULL,
  `order_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `dispatches_driver_id_d7c73469_fk_users_id` (`driver_id`),
  KEY `dispatches_invoice_id_d4febf4d_fk_invoices_id` (`invoice_id`),
  KEY `dispatches_order_id_79ad160d_fk_orders_id` (`order_id`),
  CONSTRAINT `dispatches_driver_id_d7c73469_fk_users_id` FOREIGN KEY (`driver_id`) REFERENCES `users` (`id`),
  CONSTRAINT `dispatches_invoice_id_d4febf4d_fk_invoices_id` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`),
  CONSTRAINT `dispatches_order_id_79ad160d_fk_orders_id` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `distributor_demands`;
CREATE TABLE `distributor_demands` (
  `id` int NOT NULL AUTO_INCREMENT,
  `required_quantity` int unsigned NOT NULL,
  `fulfilled_quantity` int unsigned NOT NULL,
  `remaining_quantity` int unsigned NOT NULL,
  `priority` varchar(20) NOT NULL,
  `demand_status` varchar(30) NOT NULL,
  `requested_date` date NOT NULL,
  `required_by_date` date DEFAULT NULL,
  `created_by_user_id` int NOT NULL,
  `distributor_id` int NOT NULL,
  `updated_by_user_id` int DEFAULT NULL,
  `product_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `distributor_demands_product_id_c3333d99_fk_products_id` (`product_id`),
  KEY `distributor_demands_created_by_user_id_8e1265fc_fk_users_id` (`created_by_user_id`),
  KEY `distributor_demands_distributor_id_97477a3f_fk_distributors_id` (`distributor_id`),
  KEY `distributor_demands_updated_by_user_id_8cbaef99_fk_users_id` (`updated_by_user_id`),
  CONSTRAINT `distributor_demands_created_by_user_id_8e1265fc_fk_users_id` FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `distributor_demands_distributor_id_97477a3f_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `distributor_demands_product_id_c3333d99_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `distributor_demands_updated_by_user_id_8cbaef99_fk_users_id` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `distributor_demands_chk_1` CHECK ((`required_quantity` >= 0)),
  CONSTRAINT `distributor_demands_chk_2` CHECK ((`fulfilled_quantity` >= 0)),
  CONSTRAINT `distributor_demands_chk_3` CHECK ((`remaining_quantity` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `distributor_inventory`;
CREATE TABLE `distributor_inventory` (
  `id` int NOT NULL AUTO_INCREMENT,
  `original_batch_no` varchar(80) NOT NULL,
  `warehouse_batch_no` varchar(80) NOT NULL,
  `source_distributor_batch_no` varchar(100) NOT NULL,
  `distributor_batch_no` varchar(100) NOT NULL,
  `quantity_received` int unsigned NOT NULL,
  `quantity_sold` int unsigned NOT NULL,
  `quantity_transferred_in` int unsigned NOT NULL,
  `quantity_transferred_out` int unsigned NOT NULL,
  `quantity_damaged` int unsigned NOT NULL,
  `quantity_returned` int unsigned NOT NULL,
  `reserved_quantity` int unsigned NOT NULL,
  `available_quantity` int unsigned NOT NULL,
  `expiry_date` date NOT NULL,
  `stock_status` varchar(20) NOT NULL,
  `created_date` datetime(6) NOT NULL,
  `updated_date` datetime(6) NOT NULL,
  `distributor_id` int NOT NULL,
  `product_id` int NOT NULL,
  `source_warehouse_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `distributor_inventory_product_id_4ab725a0_fk_products_id` (`product_id`),
  KEY `distributor_inventor_source_warehouse_id_8d647881_fk_warehouse` (`source_warehouse_id`),
  KEY `distributor_inventory_distributor_id_291cbdd7_fk_distributors_id` (`distributor_id`),
  CONSTRAINT `distributor_inventor_source_warehouse_id_8d647881_fk_warehouse` FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses` (`id`),
  CONSTRAINT `distributor_inventory_distributor_id_291cbdd7_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `distributor_inventory_product_id_4ab725a0_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `distributor_inventory_chk_1` CHECK ((`quantity_received` >= 0)),
  CONSTRAINT `distributor_inventory_chk_2` CHECK ((`quantity_sold` >= 0)),
  CONSTRAINT `distributor_inventory_chk_3` CHECK ((`quantity_transferred_in` >= 0)),
  CONSTRAINT `distributor_inventory_chk_4` CHECK ((`quantity_transferred_out` >= 0)),
  CONSTRAINT `distributor_inventory_chk_5` CHECK ((`quantity_damaged` >= 0)),
  CONSTRAINT `distributor_inventory_chk_6` CHECK ((`quantity_returned` >= 0)),
  CONSTRAINT `distributor_inventory_chk_7` CHECK ((`reserved_quantity` >= 0)),
  CONSTRAINT `distributor_inventory_chk_8` CHECK ((`available_quantity` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `distributor_transfer_logs`;
CREATE TABLE `distributor_transfer_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `action` varchar(40) NOT NULL,
  `batch_no` varchar(100) NOT NULL,
  `quantity` int unsigned NOT NULL,
  `previous_source_quantity` int unsigned NOT NULL,
  `new_source_quantity` int unsigned NOT NULL,
  `previous_destination_quantity` int unsigned NOT NULL,
  `new_destination_quantity` int unsigned NOT NULL,
  `action_date` datetime(6) NOT NULL,
  `remarks` longtext NOT NULL,
  `action_by_user_id` int NOT NULL,
  `from_distributor_id` int NOT NULL,
  `to_distributor_id` int NOT NULL,
  `transfer_id` int NOT NULL,
  `product_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `distributor_transfer_logs_action_by_user_id_1184f565_fk_users_id` (`action_by_user_id`),
  KEY `distributor_transfer_from_distributor_id_d2710fba_fk_distribut` (`from_distributor_id`),
  KEY `distributor_transfer_to_distributor_id_66ca1903_fk_distribut` (`to_distributor_id`),
  KEY `distributor_transfer_transfer_id_aeb16972_fk_distribut` (`transfer_id`),
  KEY `distributor_transfer_logs_product_id_ee167fa9_fk_products_id` (`product_id`),
  CONSTRAINT `distributor_transfer_from_distributor_id_d2710fba_fk_distribut` FOREIGN KEY (`from_distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `distributor_transfer_logs_action_by_user_id_1184f565_fk_users_id` FOREIGN KEY (`action_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `distributor_transfer_logs_product_id_ee167fa9_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `distributor_transfer_to_distributor_id_66ca1903_fk_distribut` FOREIGN KEY (`to_distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `distributor_transfer_transfer_id_aeb16972_fk_distribut` FOREIGN KEY (`transfer_id`) REFERENCES `distributor_transfers` (`id`),
  CONSTRAINT `distributor_transfer_logs_chk_1` CHECK ((`quantity` >= 0)),
  CONSTRAINT `distributor_transfer_logs_chk_2` CHECK ((`previous_source_quantity` >= 0)),
  CONSTRAINT `distributor_transfer_logs_chk_3` CHECK ((`new_source_quantity` >= 0)),
  CONSTRAINT `distributor_transfer_logs_chk_4` CHECK ((`previous_destination_quantity` >= 0)),
  CONSTRAINT `distributor_transfer_logs_chk_5` CHECK ((`new_destination_quantity` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `distributor_transfers`;
CREATE TABLE `distributor_transfers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `original_batch_no` varchar(80) NOT NULL,
  `source_distributor_batch` varchar(100) NOT NULL,
  `destination_distributor_batch` varchar(100) NOT NULL,
  `requested_quantity` int unsigned NOT NULL,
  `available_quantity` int unsigned NOT NULL,
  `transfer_quantity` int unsigned NOT NULL,
  `remaining_demand` int unsigned NOT NULL,
  `transfer_status` varchar(20) NOT NULL,
  `requested_date` datetime(6) NOT NULL,
  `approved_date` datetime(6) DEFAULT NULL,
  `completed_date` datetime(6) DEFAULT NULL,
  `remarks` longtext NOT NULL,
  `approved_by_user_id` int DEFAULT NULL,
  `completed_by_user_id` int DEFAULT NULL,
  `demand_id` int DEFAULT NULL,
  `destination_inventory_id` int DEFAULT NULL,
  `from_distributor_id` int NOT NULL,
  `requested_by_user_id` int NOT NULL,
  `source_inventory_id` int NOT NULL,
  `to_distributor_id` int NOT NULL,
  `product_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `distributor_transfers_product_id_fe43159d_fk_products_id` (`product_id`),
  KEY `distributor_transfers_approved_by_user_id_f343f243_fk_users_id` (`approved_by_user_id`),
  KEY `distributor_transfers_completed_by_user_id_7dfb98f2_fk_users_id` (`completed_by_user_id`),
  KEY `distributor_transfer_demand_id_e434b2a5_fk_distribut` (`demand_id`),
  KEY `distributor_transfer_destination_inventor_5ef11116_fk_distribut` (`destination_inventory_id`),
  KEY `distributor_transfer_from_distributor_id_11861b53_fk_distribut` (`from_distributor_id`),
  KEY `distributor_transfers_requested_by_user_id_c0813d95_fk_users_id` (`requested_by_user_id`),
  KEY `distributor_transfer_source_inventory_id_3cc2322a_fk_distribut` (`source_inventory_id`),
  KEY `distributor_transfer_to_distributor_id_11ed6d38_fk_distribut` (`to_distributor_id`),
  CONSTRAINT `distributor_transfer_demand_id_e434b2a5_fk_distribut` FOREIGN KEY (`demand_id`) REFERENCES `distributor_demands` (`id`),
  CONSTRAINT `distributor_transfer_destination_inventor_5ef11116_fk_distribut` FOREIGN KEY (`destination_inventory_id`) REFERENCES `distributor_inventory` (`id`),
  CONSTRAINT `distributor_transfer_from_distributor_id_11861b53_fk_distribut` FOREIGN KEY (`from_distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `distributor_transfer_source_inventory_id_3cc2322a_fk_distribut` FOREIGN KEY (`source_inventory_id`) REFERENCES `distributor_inventory` (`id`),
  CONSTRAINT `distributor_transfer_to_distributor_id_11ed6d38_fk_distribut` FOREIGN KEY (`to_distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `distributor_transfers_approved_by_user_id_f343f243_fk_users_id` FOREIGN KEY (`approved_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `distributor_transfers_completed_by_user_id_7dfb98f2_fk_users_id` FOREIGN KEY (`completed_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `distributor_transfers_product_id_fe43159d_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `distributor_transfers_requested_by_user_id_c0813d95_fk_users_id` FOREIGN KEY (`requested_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `distributor_transfers_chk_1` CHECK ((`requested_quantity` >= 0)),
  CONSTRAINT `distributor_transfers_chk_2` CHECK ((`available_quantity` >= 0)),
  CONSTRAINT `distributor_transfers_chk_3` CHECK ((`transfer_quantity` >= 0)),
  CONSTRAINT `distributor_transfers_chk_4` CHECK ((`remaining_demand` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `distributors`;
CREATE TABLE `distributors` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(200) NOT NULL,
  `gst_no` varchar(30) NOT NULL,
  `address` longtext NOT NULL,
  `contact_person` varchar(150) NOT NULL,
  `phone` varchar(20) NOT NULL,
  `credit_limit` decimal(12,2) NOT NULL,
  `status` varchar(20) NOT NULL,
  `company_id` int NOT NULL,
  `territory_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_dist_company_code` (`company_id`,`code`),
  KEY `distributors_territory_id_c6ffd903_fk_territories_id` (`territory_id`),
  CONSTRAINT `distributors_company_id_1c37d9a7_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `distributors_territory_id_c6ffd903_fk_territories_id` FOREIGN KEY (`territory_id`) REFERENCES `territories` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `django_content_type`;
CREATE TABLE `django_content_type` (
  `id` int NOT NULL AUTO_INCREMENT,
  `app_label` varchar(100) NOT NULL,
  `model` varchar(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `django_content_type_app_label_model_76bd3d3b_uniq` (`app_label`,`model`)
) ENGINE=InnoDB AUTO_INCREMENT=28 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `django_migrations`;
CREATE TABLE `django_migrations` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `app` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `applied` datetime(6) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `invoices`;
CREATE TABLE `invoices` (
  `id` int NOT NULL AUTO_INCREMENT,
  `order_type` varchar(1) NOT NULL,
  `party_name` varchar(200) NOT NULL,
  `invoice_no` varchar(60) NOT NULL,
  `date` date NOT NULL,
  `due_date` date NOT NULL,
  `subtotal` decimal(12,2) NOT NULL,
  `discount_total` decimal(12,2) NOT NULL,
  `tax_total` decimal(12,2) NOT NULL,
  `total` decimal(12,2) NOT NULL,
  `paid_amount` decimal(12,2) NOT NULL,
  `status` varchar(20) NOT NULL,
  `company_id` int NOT NULL,
  `distributor_id` int NOT NULL,
  `order_id` int NOT NULL,
  `retailer_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_inv_company_no` (`company_id`,`invoice_no`),
  KEY `invoices_order_id_ebb2d34a_fk_orders_id` (`order_id`),
  KEY `invoices_retailer_id_74b017e2_fk_retailers_id` (`retailer_id`),
  KEY `invoices_distributor_id_76572b3b_fk_distributors_id` (`distributor_id`),
  CONSTRAINT `invoices_company_id_88ec16f4_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `invoices_distributor_id_76572b3b_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `invoices_order_id_ebb2d34a_fk_orders_id` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`),
  CONSTRAINT `invoices_retailer_id_74b017e2_fk_retailers_id` FOREIGN KEY (`retailer_id`) REFERENCES `retailers` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `order_items`;
CREATE TABLE `order_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `qty` int unsigned NOT NULL,
  `free_qty` int unsigned NOT NULL,
  `rate` decimal(12,2) NOT NULL,
  `discount` decimal(12,2) NOT NULL,
  `tax` decimal(12,2) NOT NULL,
  `order_id` int NOT NULL,
  `product_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `order_items_order_id_412ad78b_fk_orders_id` (`order_id`),
  KEY `order_items_product_id_dd557d5a_fk_products_id` (`product_id`),
  CONSTRAINT `order_items_order_id_412ad78b_fk_orders_id` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`),
  CONSTRAINT `order_items_product_id_dd557d5a_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `order_items_chk_1` CHECK ((`qty` >= 0)),
  CONSTRAINT `order_items_chk_2` CHECK ((`free_qty` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `orders`;
CREATE TABLE `orders` (
  `id` int NOT NULL AUTO_INCREMENT,
  `order_no` varchar(60) NOT NULL,
  `type` varchar(1) NOT NULL,
  `date` date NOT NULL,
  `status` varchar(20) NOT NULL,
  `subtotal` decimal(12,2) NOT NULL,
  `discount_total` decimal(12,2) NOT NULL,
  `tax_total` decimal(12,2) NOT NULL,
  `total` decimal(12,2) NOT NULL,
  `scheme_applied_name` varchar(200) NOT NULL,
  `notes` longtext NOT NULL,
  `company_id` int NOT NULL,
  `created_by_user_id` int NOT NULL,
  `distributor_id` int NOT NULL,
  `retailer_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_order_company_no` (`company_id`,`order_no`),
  KEY `orders_retailer_id_2a0edd11_fk_retailers_id` (`retailer_id`),
  KEY `orders_created_by_user_id_de53cc9e_fk_users_id` (`created_by_user_id`),
  KEY `orders_distributor_id_89f96a05_fk_distributors_id` (`distributor_id`),
  CONSTRAINT `orders_company_id_2cb2b8f5_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `orders_created_by_user_id_de53cc9e_fk_users_id` FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `orders_distributor_id_89f96a05_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `orders_retailer_id_2a0edd11_fk_retailers_id` FOREIGN KEY (`retailer_id`) REFERENCES `retailers` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `payments`;
CREATE TABLE `payments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `mode` varchar(30) NOT NULL,
  `amount` decimal(12,2) NOT NULL,
  `date` date NOT NULL,
  `ref_no` varchar(120) NOT NULL,
  `invoice_id` int NOT NULL,
  `recorded_by_user_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `payments_invoice_id_09b5e2bf_fk_invoices_id` (`invoice_id`),
  KEY `payments_recorded_by_user_id_9d27d7b8_fk_users_id` (`recorded_by_user_id`),
  CONSTRAINT `payments_invoice_id_09b5e2bf_fk_invoices_id` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`),
  CONSTRAINT `payments_recorded_by_user_id_9d27d7b8_fk_users_id` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `products`;
CREATE TABLE `products` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sku` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `hsn` varchar(30) NOT NULL,
  `unit` varchar(40) NOT NULL,
  `pack_size` varchar(80) NOT NULL,
  `mrp` decimal(12,2) NOT NULL,
  `pts` decimal(12,2) NOT NULL,
  `ptr` decimal(12,2) NOT NULL,
  `tax_rate` decimal(5,2) NOT NULL,
  `reorder_level` int unsigned NOT NULL,
  `status` varchar(20) NOT NULL,
  `category_id` int NOT NULL,
  `company_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_prod_company_sku` (`company_id`,`sku`),
  KEY `products_category_id_a7a3a156_fk_categories_id` (`category_id`),
  CONSTRAINT `products_category_id_a7a3a156_fk_categories_id` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`),
  CONSTRAINT `products_company_id_85cab11e_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `products_chk_1` CHECK ((`reorder_level` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `retailers`;
CREATE TABLE `retailers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `gst_no` varchar(30) NOT NULL,
  `type` varchar(40) NOT NULL,
  `address` longtext NOT NULL,
  `phone` varchar(20) NOT NULL,
  `credit_limit` decimal(12,2) NOT NULL,
  `status` varchar(20) NOT NULL,
  `beat_id` int NOT NULL,
  `distributor_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `retailers_beat_id_3f38fa6c_fk_beats_id` (`beat_id`),
  KEY `retailers_distributor_id_cb2712ad_fk_distributors_id` (`distributor_id`),
  CONSTRAINT `retailers_beat_id_3f38fa6c_fk_beats_id` FOREIGN KEY (`beat_id`) REFERENCES `beats` (`id`),
  CONSTRAINT `retailers_distributor_id_cb2712ad_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `roles`;
CREATE TABLE `roles` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `permissions` json NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `scheme_products`;
CREATE TABLE `scheme_products` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `scheme_id` int NOT NULL,
  `product_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `scheme_products_scheme_id_product_id_ecac0d61_uniq` (`scheme_id`,`product_id`),
  KEY `scheme_products_product_id_b4568c58_fk_products_id` (`product_id`),
  CONSTRAINT `scheme_products_product_id_b4568c58_fk_products_id` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `scheme_products_scheme_id_b59b2df4_fk_schemes_id` FOREIGN KEY (`scheme_id`) REFERENCES `schemes` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `schemes`;
CREATE TABLE `schemes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `type` varchar(30) NOT NULL,
  `start` date NOT NULL,
  `end` date NOT NULL,
  `rule_json` json NOT NULL,
  `status` varchar(20) NOT NULL,
  `company_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `schemes_company_id_a85ee33e_fk_companies_id` (`company_id`),
  CONSTRAINT `schemes_company_id_a85ee33e_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `territories`;
CREATE TABLE `territories` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `region` varchar(100) NOT NULL,
  `city` varchar(100) NOT NULL,
  `company_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_territory_company_name` (`company_id`,`name`),
  CONSTRAINT `territories_company_id_287fe6b5_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `users`;
CREATE TABLE `users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `email` varchar(254) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `phone` varchar(20) NOT NULL,
  `address` longtext,
  `business_name` varchar(200) DEFAULT NULL,
  `status` varchar(20) NOT NULL,
  `role_id` int NOT NULL,
  `company_id` int NOT NULL,
  `linked_distributor_id` int DEFAULT NULL,
  `linked_retailer_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`),
  KEY `users_role_id_1900a745_fk_roles_id` (`role_id`),
  KEY `users_company_id_23a5e9c4_fk_companies_id` (`company_id`),
  KEY `users_linked_distributor_id_d9db3232_fk_distributors_id` (`linked_distributor_id`),
  KEY `users_linked_retailer_id_65c067c7_fk_retailers_id` (`linked_retailer_id`),
  CONSTRAINT `users_company_id_23a5e9c4_fk_companies_id` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `users_linked_distributor_id_d9db3232_fk_distributors_id` FOREIGN KEY (`linked_distributor_id`) REFERENCES `distributors` (`id`),
  CONSTRAINT `users_linked_retailer_id_65c067c7_fk_retailers_id` FOREIGN KEY (`linked_retailer_id`) REFERENCES `retailers` (`id`),
  CONSTRAINT `users_role_id_1900a745_fk_roles_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DROP TABLE IF EXISTS `warehouses`;
CREATE TABLE `warehouses` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `location` varchar(200) NOT NULL,
  `distributor_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `warehouses_distributor_id_6662b358_fk_distributors_id` (`distributor_id`),
  CONSTRAINT `warehouses_distributor_id_6662b358_fk_distributors_id` FOREIGN KEY (`distributor_id`) REFERENCES `distributors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Seed data for roles
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (1, 'Super Admin', '{"roles:view": true, "reports:view": true, "users:manage": true, "products:view": true, "products:manage": true, "settings:manage": true, "distributors:view": true, "distributors:approve": true}');
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (2, 'Company Manager', '{"reports:view": true, "schemes:view": true, "products:view": true, "claims:approve": true, "schemes:manage": true, "products:manage": true, "distributors:view": true, "distributors:approve": true, "orders:primary_approve": true}');
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (3, 'Distributor', '{"stock:view": true, "schemes:view": true, "stock:manage": true, "claims:create": true, "invoices:view": true, "products:view": true, "retailers:view": true, "dispatches:view": true, "invoices:create": true, "payments:record": true, "retailers:manage": true, "credit_notes:view": true, "orders:primary_create": true, "orders:secondary_manage": true}');
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (4, 'Salesman', '{"schemes:view": true, "invoices:view": true, "products:view": true, "retailers:view": true, "payments:record": true, "retailers:manage": true, "orders:secondary_create": true}');
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (5, 'Retailer', '{"schemes:view": true, "invoices:view": true, "products:view": true, "orders:secondary_create": true}');
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (6, 'Accountant', '{"reports:view": true, "invoices:view": true, "payments:record": true, "credit_notes:view": true}');
INSERT INTO `roles` (`id`, `name`, `permissions`) VALUES (7, 'Delivery Staff', '{"dispatches:view": true, "dispatches:update": true}');

-- Seed data for django_content_type
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (6, 'accounts', 'company');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (4, 'accounts', 'role');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (5, 'accounts', 'user');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (1, 'auth', 'group');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (2, 'auth', 'permission');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (3, 'contenttypes', 'contenttype');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (7, 'dms', 'auditlog');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (8, 'dms', 'batch');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (9, 'dms', 'beat');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (10, 'dms', 'category');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (11, 'dms', 'claim');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (12, 'dms', 'creditnote');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (13, 'dms', 'dispatch');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (14, 'dms', 'distributor');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (15, 'dms', 'distributordemand');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (16, 'dms', 'distributorinventory');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (17, 'dms', 'distributortransfer');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (18, 'dms', 'distributortransferlog');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (19, 'dms', 'invoice');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (20, 'dms', 'order');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (21, 'dms', 'orderitem');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (22, 'dms', 'payment');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (23, 'dms', 'product');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (24, 'dms', 'retailer');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (25, 'dms', 'scheme');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (26, 'dms', 'territory');
INSERT INTO `django_content_type` (`id`, `app_label`, `model`) VALUES (27, 'dms', 'warehouse');

-- Seed data for auth_permission
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (1, 'Can add permission', 2, 'add_permission');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (2, 'Can change permission', 2, 'change_permission');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (3, 'Can delete permission', 2, 'delete_permission');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (4, 'Can view permission', 2, 'view_permission');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (5, 'Can add group', 1, 'add_group');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (6, 'Can change group', 1, 'change_group');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (7, 'Can delete group', 1, 'delete_group');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (8, 'Can view group', 1, 'view_group');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (9, 'Can add content type', 3, 'add_contenttype');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (10, 'Can change content type', 3, 'change_contenttype');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (11, 'Can delete content type', 3, 'delete_contenttype');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (12, 'Can view content type', 3, 'view_contenttype');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (13, 'Can add Role', 4, 'add_role');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (14, 'Can change Role', 4, 'change_role');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (15, 'Can delete Role', 4, 'delete_role');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (16, 'Can view Role', 4, 'view_role');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (17, 'Can add User', 5, 'add_user');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (18, 'Can change User', 5, 'change_user');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (19, 'Can delete User', 5, 'delete_user');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (20, 'Can view User', 5, 'view_user');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (21, 'Can add Company', 6, 'add_company');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (22, 'Can change Company', 6, 'change_company');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (23, 'Can delete Company', 6, 'delete_company');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (24, 'Can view Company', 6, 'view_company');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (25, 'Can add audit log', 7, 'add_auditlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (26, 'Can change audit log', 7, 'change_auditlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (27, 'Can delete audit log', 7, 'delete_auditlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (28, 'Can view audit log', 7, 'view_auditlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (29, 'Can add beat', 9, 'add_beat');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (30, 'Can change beat', 9, 'change_beat');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (31, 'Can delete beat', 9, 'delete_beat');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (32, 'Can view beat', 9, 'view_beat');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (33, 'Can add category', 10, 'add_category');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (34, 'Can change category', 10, 'change_category');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (35, 'Can delete category', 10, 'delete_category');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (36, 'Can view category', 10, 'view_category');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (37, 'Can add distributor', 14, 'add_distributor');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (38, 'Can change distributor', 14, 'change_distributor');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (39, 'Can delete distributor', 14, 'delete_distributor');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (40, 'Can view distributor', 14, 'view_distributor');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (41, 'Can add claim', 11, 'add_claim');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (42, 'Can change claim', 11, 'change_claim');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (43, 'Can delete claim', 11, 'delete_claim');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (44, 'Can view claim', 11, 'view_claim');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (45, 'Can add distributor demand', 15, 'add_distributordemand');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (46, 'Can change distributor demand', 15, 'change_distributordemand');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (47, 'Can delete distributor demand', 15, 'delete_distributordemand');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (48, 'Can view distributor demand', 15, 'view_distributordemand');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (49, 'Can add distributor inventory', 16, 'add_distributorinventory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (50, 'Can change distributor inventory', 16, 'change_distributorinventory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (51, 'Can delete distributor inventory', 16, 'delete_distributorinventory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (52, 'Can view distributor inventory', 16, 'view_distributorinventory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (53, 'Can add distributor transfer', 17, 'add_distributortransfer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (54, 'Can change distributor transfer', 17, 'change_distributortransfer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (55, 'Can delete distributor transfer', 17, 'delete_distributortransfer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (56, 'Can view distributor transfer', 17, 'view_distributortransfer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (57, 'Can add invoice', 19, 'add_invoice');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (58, 'Can change invoice', 19, 'change_invoice');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (59, 'Can delete invoice', 19, 'delete_invoice');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (60, 'Can view invoice', 19, 'view_invoice');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (61, 'Can add credit note', 12, 'add_creditnote');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (62, 'Can change credit note', 12, 'change_creditnote');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (63, 'Can delete credit note', 12, 'delete_creditnote');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (64, 'Can view credit note', 12, 'view_creditnote');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (65, 'Can add order', 20, 'add_order');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (66, 'Can change order', 20, 'change_order');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (67, 'Can delete order', 20, 'delete_order');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (68, 'Can view order', 20, 'view_order');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (69, 'Can add dispatch', 13, 'add_dispatch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (70, 'Can change dispatch', 13, 'change_dispatch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (71, 'Can delete dispatch', 13, 'delete_dispatch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (72, 'Can view dispatch', 13, 'view_dispatch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (73, 'Can add payment', 22, 'add_payment');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (74, 'Can change payment', 22, 'change_payment');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (75, 'Can delete payment', 22, 'delete_payment');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (76, 'Can view payment', 22, 'view_payment');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (77, 'Can add product', 23, 'add_product');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (78, 'Can change product', 23, 'change_product');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (79, 'Can delete product', 23, 'delete_product');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (80, 'Can view product', 23, 'view_product');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (81, 'Can add order item', 21, 'add_orderitem');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (82, 'Can change order item', 21, 'change_orderitem');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (83, 'Can delete order item', 21, 'delete_orderitem');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (84, 'Can view order item', 21, 'view_orderitem');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (85, 'Can add distributor transfer log', 18, 'add_distributortransferlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (86, 'Can change distributor transfer log', 18, 'change_distributortransferlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (87, 'Can delete distributor transfer log', 18, 'delete_distributortransferlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (88, 'Can view distributor transfer log', 18, 'view_distributortransferlog');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (89, 'Can add retailer', 24, 'add_retailer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (90, 'Can change retailer', 24, 'change_retailer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (91, 'Can delete retailer', 24, 'delete_retailer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (92, 'Can view retailer', 24, 'view_retailer');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (93, 'Can add scheme', 25, 'add_scheme');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (94, 'Can change scheme', 25, 'change_scheme');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (95, 'Can delete scheme', 25, 'delete_scheme');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (96, 'Can view scheme', 25, 'view_scheme');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (97, 'Can add territory', 26, 'add_territory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (98, 'Can change territory', 26, 'change_territory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (99, 'Can delete territory', 26, 'delete_territory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (100, 'Can view territory', 26, 'view_territory');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (101, 'Can add warehouse', 27, 'add_warehouse');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (102, 'Can change warehouse', 27, 'change_warehouse');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (103, 'Can delete warehouse', 27, 'delete_warehouse');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (104, 'Can view warehouse', 27, 'view_warehouse');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (105, 'Can add batch', 8, 'add_batch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (106, 'Can change batch', 8, 'change_batch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (107, 'Can delete batch', 8, 'delete_batch');
INSERT INTO `auth_permission` (`id`, `name`, `content_type_id`, `codename`) VALUES (108, 'Can view batch', 8, 'view_batch');

-- Seed data for django_migrations
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (1, 'accounts', '0001_initial', '2026-12-26 13:20:58.594354');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (2, 'contenttypes', '0001_initial', '2026-12-26 13:20:58.628133');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (3, 'contenttypes', '0002_remove_content_type_name', '2026-12-26 13:20:58.719205');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (4, 'auth', '0001_initial', '2026-12-26 13:20:59.074773');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (5, 'auth', '0002_alter_permission_name_max_length', '2026-12-26 13:20:59.128316');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (6, 'auth', '0003_alter_user_email_max_length', '2026-12-26 13:20:59.134126');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (7, 'auth', '0004_alter_user_username_opts', '2026-12-26 13:20:59.140726');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (8, 'auth', '0005_alter_user_last_login_null', '2026-12-26 13:20:59.146549');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (9, 'auth', '0006_require_contenttypes_0002', '2026-12-26 13:20:59.148626');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (10, 'auth', '0007_alter_validators_add_error_messages', '2026-12-26 13:20:59.154005');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (11, 'auth', '0008_alter_user_username_max_length', '2026-12-26 13:20:59.159247');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (12, 'auth', '0009_alter_user_last_name_max_length', '2026-12-26 13:20:59.164130');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (13, 'auth', '0010_alter_group_name_max_length', '2026-12-26 13:20:59.178564');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (14, 'auth', '0011_update_proxy_permissions', '2026-12-26 13:20:59.184917');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (15, 'auth', '0012_alter_user_first_name_max_length', '2026-12-26 13:20:59.190701');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (16, 'accounts', '0002_company_user_company', '2026-12-28 06:39:39.648683');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (17, 'dms', '0001_initial', '2026-12-28 06:39:44.475834');
INSERT INTO `django_migrations` (`id`, `app`, `name`, `applied`) VALUES (18, 'accounts', '0003_user_linked_distributor_user_linked_retailer', '2026-12-28 06:39:44.743933');

SET FOREIGN_KEY_CHECKS=1;
