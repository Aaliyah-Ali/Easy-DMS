from datetime import date, timedelta

from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import Company, Role
from .models import Batch, DistributorDemand, DistributorInventory, DistributorTransferLog, Territory


class DmsEndToEndAndIsolationTests(TestCase):
    def setUp(self):
        cache.clear()
        call_command('seed_roles')
        self.today = date.today().isoformat()
        self.next_year = (date.today() + timedelta(days=365)).isoformat()
        self.next_month = (date.today() + timedelta(days=30)).isoformat()

        # Register Company A (Maharashtra) & Company B (Rajasthan)
        self.admin_a = self._register_and_auth(
            'Apollo Pharma Dist Co', 'Admin Alpha', 'alpha@apollo.com', '9811110001', 'AlphaSecret#1'
        )
        self.admin_b = self._register_and_auth(
            'Bikaner Consumer Goods', 'Admin Beta', 'beta@bikaner.com', '9822220001', 'BetaSecret#1'
        )

    def _register_and_auth(self, company_name, name, email, phone, password):
        client = APIClient()
        res = client.post(
            '/api/auth/register-company/',
            {
                'company_name': company_name,
                'name': name,
                'email': email,
                'phone': phone,
                'password': password,
            },
            format='json',
        )
        assert res.status_code == status.HTTP_201_CREATED, res.data
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return client

    def _login_as(self, email, password):
        res = APIClient().post('/api/auth/login/', {'email': email, 'password': password}, format='json')
        assert res.status_code == status.HTTP_200_OK, res.data
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return client

    def test_complete_end_to_end_workflows_and_multi_company_isolation(self):
        # 1. Company A creates Territories (Pune x2 regions/areas, Mumbai x1)
        t_pune_w = self.admin_a.post(
            '/api/dms/territories/',
            {'name': 'Pune West', 'region': 'Maharashtra', 'city': 'Pune'},
            format='json',
        )
        t_pune_e = self.admin_a.post(
            '/api/dms/territories/',
            {'name': 'Pune East', 'region': 'Maharashtra', 'city': 'Pune'},
            format='json',
        )
        t_mumbai = self.admin_a.post(
            '/api/dms/territories/',
            {'name': 'Mumbai Central', 'region': 'Maharashtra', 'city': 'Mumbai'},
            format='json',
        )
        self.assertEqual(t_pune_w.status_code, 201)
        self.assertEqual(t_pune_e.status_code, 201)
        self.assertEqual(t_mumbai.status_code, 201)

        # Create 3 Distributors in Company A and approve all
        d1 = self.admin_a.post(
            '/api/dms/distributors/',
            {
                'territory': t_pune_w.data['id'],
                'code': 'DIS-A1',
                'name': 'Sai Medicos Pune West',
                'gst_no': '27AABCS1429B1Z5',
                'address': 'Kothrud, Pune',
                'contact_person': 'Suresh Patil',
                'phone': '9811110011',
                'credit_limit': 500000,
            },
            format='json',
        )
        d2 = self.admin_a.post(
            '/api/dms/distributors/',
            {
                'territory': t_pune_e.data['id'],
                'code': 'DIS-A2',
                'name': 'Deccan Pharma Pune East',
                'gst_no': '27AABCS1429B1Z6',
                'address': 'Viman Nagar, Pune',
                'contact_person': 'Neha Kulkarni',
                'phone': '9811110012',
                'credit_limit': 500000,
            },
            format='json',
        )
        d3 = self.admin_a.post(
            '/api/dms/distributors/',
            {
                'territory': t_mumbai.data['id'],
                'code': 'DIS-A3',
                'name': 'Gateway Traders Mumbai',
                'gst_no': '27AABCS1429B1Z7',
                'address': 'Dadar, Mumbai',
                'contact_person': 'Rohan Shah',
                'phone': '9811110013',
                'credit_limit': 500000,
            },
            format='json',
        )
        for d in (d1, d2, d3):
            self.assertEqual(d.status_code, 201)
            appr = self.admin_a.patch(f"/api/dms/distributors/{d.data['id']}/status/", {'status': 'Active'}, format='json')
            self.assertEqual(appr.status_code, 200)

        # Create Category, Product, Offer, Warehouses, Stock Batch
        cat_a = self.admin_a.post('/api/dms/categories/', {'name': 'Pain Relief'}, format='json')
        self.assertEqual(cat_a.status_code, 201)
        prod_a = self.admin_a.post(
            '/api/dms/products/',
            {
                'category': cat_a.data['id'],
                'sku': 'MED-501',
                'name': 'Paracetamol 650 Strip',
                'hsn': '300490',
                'unit': 'Box',
                'pack_size': '10x10',
                'mrp': '120.00',
                'pts': '80.00',
                'ptr': '100.00',
                'tax_rate': '12.00',
                'reorder_level': 10,
            },
            format='json',
        )
        self.assertEqual(prod_a.status_code, 201)

        # Create Company A users across operational roles
        roles_by_name = {r.name: r.id for r in Role.objects.all()}
        users_to_create = [
            ('Company Manager', 'cm@apollo.com', 'CmPass#2026', None),
            ('Distributor', 'dist1@apollo.com', 'D1Pass#2026', d1.data['id']),
            ('Distributor', 'dist2@apollo.com', 'D2Pass#2026', d2.data['id']),
            ('Distributor', 'dist3@apollo.com', 'D3Pass#2026', d3.data['id']),
            ('Salesman', 'sales@apollo.com', 'SalPass#2026', d1.data['id']),
            ('Accountant', 'acc@apollo.com', 'AccPass#2026', None),
            ('Delivery Staff', 'del@apollo.com', 'DelPass#2026', None),
        ]
        created_users = {}
        for role_name, email, pwd, dist_link in users_to_create:
            payload = {
                'name': f'{role_name} A',
                'email': email,
                'phone': '9811119999',
                'role_id': roles_by_name[role_name],
                'password': pwd,
            }
            if dist_link:
                payload['linked_distributor_id'] = dist_link
            r = self.admin_a.post('/api/auth/users/', payload, format='json')
            self.assertEqual(r.status_code, 201, r.data)
            created_users[email] = r.data['id']

        cm_client = self._login_as('cm@apollo.com', 'CmPass#2026')
        d1_client = self._login_as('dist1@apollo.com', 'D1Pass#2026')
        d2_client = self._login_as('dist2@apollo.com', 'D2Pass#2026')
        d3_client = self._login_as('dist3@apollo.com', 'D3Pass#2026')
        sales_client = self._login_as('sales@apollo.com', 'SalPass#2026')
        acc_client = self._login_as('acc@apollo.com', 'AccPass#2026')
        del_client = self._login_as('del@apollo.com', 'DelPass#2026')

        # Create Beat & Retailer for D1, then Retailer User
        beat_a = d1_client.post(
            '/api/dms/beats/',
            {'name': 'Monday Kothrud', 'route': 'Paud Road', 'salesman': created_users['sales@apollo.com']},
            format='json',
        )
        self.assertEqual(beat_a.status_code, 201)
        ret_a = d1_client.post(
            '/api/dms/retailers/',
            {
                'distributor': d1.data['id'],
                'beat': beat_a.data['id'],
                'name': 'City Chemist Shop',
                'gst_no': 'Unregistered',
                'type': 'Chemist',
                'address': 'Shop 4, Paud Road, Pune',
                'phone': '9811118888',
                'credit_limit': 50000,
            },
            format='json',
        )
        self.assertEqual(ret_a.status_code, 201)
        r_user = self.admin_a.post(
            '/api/auth/users/',
            {
                'name': 'City Chemist Owner',
                'email': 'ret@apollo.com',
                'phone': '9811118888',
                'role_id': roles_by_name['Retailer'],
                'password': 'RetPass#2026',
                'linked_distributor_id': d1.data['id'],
                'linked_retailer_id': ret_a.data['id'],
            },
            format='json',
        )
        self.assertEqual(r_user.status_code, 201)
        ret_client = self._login_as('ret@apollo.com', 'RetPass#2026')

        # Company Manager adds Scheme (10% off min 5)
        scheme = cm_client.post(
            '/api/dms/schemes/',
            {
                'name': 'Monsoon 10% Off',
                'type': 'PERCENT_DISCOUNT',
                'start': self.today,
                'end': self.next_year,
                'product_ids': [prod_a.data['id']],
                'rule_json': {'min_qty': 5, 'discount_percent': 10},
            },
            format='json',
        )
        self.assertEqual(scheme.status_code, 201)

        # Create warehouses for D1, D2, D3 and add stock batch for D1 (50 units) and D3 (40 units)
        w1 = d1_client.post('/api/dms/warehouses/', {'distributor': d1.data['id'], 'name': 'Pune W Hub', 'location': 'Pune'}, format='json')
        w2 = d2_client.post('/api/dms/warehouses/', {'distributor': d2.data['id'], 'name': 'Pune E Hub', 'location': 'Pune'}, format='json')
        w3 = d3_client.post('/api/dms/warehouses/', {'distributor': d3.data['id'], 'name': 'Mumbai Hub', 'location': 'Mumbai'}, format='json')
        self.assertEqual(w1.status_code, 201)
        self.assertEqual(w2.status_code, 201)
        self.assertEqual(w3.status_code, 201)

        b1 = d1_client.post(
            '/api/dms/batches/',
            {'product': prod_a.data['id'], 'warehouse': w1.data['id'], 'batch_no': 'B-PUNE-01', 'expiry': self.next_year, 'qty': 50},
            format='json',
        )
        b3 = d3_client.post(
            '/api/dms/batches/',
            {'product': prod_a.data['id'], 'warehouse': w3.data['id'], 'batch_no': 'B-MUM-01', 'expiry': self.next_year, 'qty': 40},
            format='json',
        )
        self.assertEqual(b1.status_code, 201)
        self.assertEqual(b3.status_code, 201)

        # WORKFLOW 1: Primary Order -> Approve -> Dispatch -> GRN Receive
        po = d1_client.post(
            '/api/dms/orders/',
            {'type': 'P', 'items': [{'product_id': prod_a.data['id'], 'qty': 10}], 'notes': 'Restock'},
            format='json',
        )
        self.assertEqual(po.status_code, 201)
        self.assertEqual(po.data['status'], 'Submitted')
        self.assertEqual(cm_client.patch(f"/api/dms/orders/{po.data['id']}/status/", {'status': 'Approved'}, format='json').status_code, 200)
        self.assertEqual(cm_client.patch(f"/api/dms/orders/{po.data['id']}/status/", {'status': 'Dispatched'}, format='json').status_code, 200)
        grn = d1_client.post(f"/api/dms/orders/{po.data['id']}/grn/", {}, format='json')
        self.assertEqual(grn.status_code, 200)
        self.assertEqual(grn.data['status'], 'Received')

        # WORKFLOW 2: Secondary Order (Salesman with Scheme) -> Bill & Dispatch (FEFO) -> POD -> Payment
        so = sales_client.post(
            '/api/dms/orders/',
            {
                'type': 'S',
                'retailer_id': ret_a.data['id'],
                'items': [{'product_id': prod_a.data['id'], 'qty': 10}],
                'notes': 'Urgent shop order',
            },
            format='json',
        )
        self.assertEqual(so.status_code, 201)
        # 10 * 100 = 1000, 10% discount = 100, tax 12% on 900 = 108 => 1008.00
        self.assertEqual(float(so.data['total']), 1008.0)

        bill = d1_client.post(f"/api/dms/orders/{so.data['id']}/bill-dispatch/", {}, format='json')
        self.assertEqual(bill.status_code, 201)
        inv_id = bill.data['invoice']['id']
        disp_id = bill.data['dispatch']['id']
        # Batch B-PUNE-01 had 50 -> FEFO deducted 10 -> 40 left
        self.assertEqual(Batch.objects.get(pk=b1.data['id']).qty, 40)

        # Retailer can view their own invoice
        self.assertEqual(len(ret_client.get('/api/dms/invoices/').data), 1)

        # Delivery Staff marks POD
        pod = del_client.post(f'/api/dms/dispatches/{disp_id}/deliver/', {'pod_note': 'Signed by owner'}, format='json')
        self.assertEqual(pod.status_code, 200)
        self.assertEqual(pod.data['status'], 'Delivered')

        # Accountant records full payment
        pay = acc_client.post(
            '/api/dms/payments/',
            {'invoice_id': inv_id, 'amount': '1008.00', 'mode': 'UPI', 'ref_no': 'UPI-998877'},
            format='json',
        )
        self.assertEqual(pay.status_code, 201)
        invs = acc_client.get('/api/dms/invoices/').data
        self.assertEqual(invs[0]['status'], 'Paid')

        # WORKFLOW 3: Claim -> Approve -> Credit Note
        claim = d1_client.post(
            '/api/dms/claims/',
            {'type': 'Damaged', 'amount': '500.00', 'reason': 'Broken box', 'proof': 'img1.jpg'},
            format='json',
        )
        self.assertEqual(claim.status_code, 201)
        res_claim = cm_client.post(f"/api/dms/claims/{claim.data['id']}/resolve/", {'status': 'Approved'}, format='json')
        self.assertEqual(res_claim.status_code, 200)
        self.assertEqual(len(cm_client.get('/api/dms/credit-notes/').data), 1)

        # WORKFLOW 4: Distributor-to-Distributor Transfer (Same City Rules & Lineage)
        demand = d2_client.post(
            '/api/dms/transfers/demands/',
            {'product_id': prod_a.data['id'], 'required_quantity': 15, 'priority': 'HIGH', 'required_by_date': self.next_month},
            format='json',
        )
        self.assertEqual(demand.status_code, 201)

        # D2 (Pune) checks stock board -> sees D1 (Pune) lot, does NOT see D3 (Mumbai) lot!
        board_d2 = d2_client.get('/api/dms/transfers/stock-board/')
        self.assertEqual(board_d2.status_code, 200)
        board_dist_ids = {row['distributor_id'] for row in board_d2.data}
        self.assertIn(d1.data['id'], board_dist_ids)
        self.assertNotIn(d3.data['id'], board_dist_ids)

        d1_lot = DistributorInventory.objects.get(distributor_id=d1.data['id'], original_batch_no='B-PUNE-01')
        d3_lot = DistributorInventory.objects.get(distributor_id=d3.data['id'], original_batch_no='B-MUM-01')

        # Cross-city transfer (Mumbai D3 -> Pune D2) MUST FAIL
        bad_city = d2_client.post(
            '/api/dms/transfers/requests/',
            {'source_inventory_id': d3_lot.id, 'requested_quantity': 5},
            format='json',
        )
        self.assertEqual(bad_city.status_code, 400)

        # Self transfer (D1 -> D1) MUST FAIL
        bad_self = d1_client.post(
            '/api/dms/transfers/requests/',
            {'source_inventory_id': d1_lot.id, 'requested_quantity': 5},
            format='json',
        )
        self.assertEqual(bad_self.status_code, 400)

        # Valid same-city request (D2 requests 12 from D1 linked to Demand)
        tr = d2_client.post(
            '/api/dms/transfers/requests/',
            {
                'source_inventory_id': d1_lot.id,
                'requested_quantity': 12,
                'demand_id': demand.data['id'],
                'remarks': 'Same-city urgent stock',
            },
            format='json',
        )
        self.assertEqual(tr.status_code, 201)
        self.assertEqual(tr.data['transfer_status'], 'REQUESTED')
        self.assertEqual(tr.data['transfer_quantity'], 12)

        # D1 approves, then D2/D1 completes transfer -> batch lineage preserved & demand updated
        self.assertEqual(d1_client.post(f"/api/dms/transfers/requests/{tr.data['id']}/approve/", {}, format='json').status_code, 200)
        comp = d2_client.post(f"/api/dms/transfers/requests/{tr.data['id']}/complete/", {}, format='json')
        self.assertEqual(comp.status_code, 200)
        d1_lot.refresh_from_db()
        self.assertEqual(d1_lot.available_quantity, 28)
        self.assertEqual(d1_lot.quantity_transferred_out, 12)
        self.assertEqual(comp.data['transfer_status'], 'COMPLETED')
        self.assertEqual(comp.data['original_batch_no'], 'B-PUNE-01')
        demand_obj = DistributorDemand.objects.get(pk=demand.data['id'])
        self.assertEqual(demand_obj.remaining_quantity, 3)
        self.assertEqual(demand_obj.demand_status, DistributorDemand.Status.PARTIALLY_FULFILLED)
        self.assertTrue(
            Batch.objects.filter(
                warehouse__distributor_id=d2.data['id'],
                batch_no=comp.data['destination_distributor_batch'],
                qty=12,
            ).exists()
        )
        self.assertGreaterEqual(DistributorTransferLog.objects.filter(transfer_id=tr.data['id']).count(), 3)

        # MULTI-COMPANY ISOLATION: Company B sets up Jaipur & checks zero leakage
        t_b = self.admin_b.post('/api/dms/territories/', {'name': 'Jaipur South', 'region': 'Rajasthan', 'city': 'Jaipur'}, format='json')
        self.assertEqual(t_b.status_code, 201)

        boot_b = self.admin_b.get('/api/dms/bootstrap/')
        self.assertEqual(boot_b.status_code, 200)
        self.assertEqual(len(boot_b.data['territories']), 1)
        self.assertEqual(len(boot_b.data['distributors']), 0)
        self.assertEqual(len(boot_b.data['products']), 0)
        self.assertEqual(len(boot_b.data['orders']), 0)
        self.assertEqual(len(boot_b.data['invoices']), 0)
        self.assertEqual(len(boot_b.data['claims']), 0)
        self.assertEqual(len(boot_b.data['distributor_transfers']), 0)

        # Cross-company mutation attempts MUST return 403/404
        d_b = self.admin_b.post(
            '/api/dms/distributors/',
            {
                'territory': t_b.data['id'],
                'code': 'DIS-B1',
                'name': 'Desert Distributors Jaipur',
                'gst_no': '08AABCS1429B1Z5',
                'address': 'MI Road, Jaipur',
                'contact_person': 'Karan Singh',
                'phone': '9822220010',
                'credit_limit': 300000,
            },
            format='json',
        )
        self.assertEqual(d_b.status_code, 201)
        cm_b_res = self.admin_b.post(
            '/api/auth/users/',
            {
                'name': 'Manager Beta',
                'email': 'cm@bikaner.com',
                'phone': '9822220002',
                'role_id': roles_by_name['Company Manager'],
                'password': 'CmBetaPass#2026',
            },
            format='json',
        )
        dist_b_res = self.admin_b.post(
            '/api/auth/users/',
            {
                'name': 'Distributor Beta',
                'email': 'distb@bikaner.com',
                'phone': '9822220003',
                'role_id': roles_by_name['Distributor'],
                'password': 'DistBetaPass#2026',
                'linked_distributor_id': d_b.data['id'],
            },
            format='json',
        )
        self.assertEqual(cm_b_res.status_code, 201)
        self.assertEqual(dist_b_res.status_code, 201)
        cm_b = self._login_as('cm@bikaner.com', 'CmBetaPass#2026')
        dist_b = self._login_as('distb@bikaner.com', 'DistBetaPass#2026')

        self.assertEqual(
            self.admin_b.patch(f"/api/dms/products/{prod_a.data['id']}/", {'ptr': '1.00'}, format='json').status_code,
            404,
        )
        self.assertEqual(
            self.admin_b.patch(f"/api/dms/distributors/{d1.data['id']}/status/", {'status': 'Blocked'}, format='json').status_code,
            404,
        )
        self.assertEqual(
            self.admin_b.post(f"/api/dms/orders/{so.data['id']}/bill-dispatch/", {}, format='json').status_code,
            403,
        )
        self.assertEqual(
            dist_b.post(f"/api/dms/orders/{so.data['id']}/bill-dispatch/", {}, format='json').status_code,
            404,
        )
        self.assertEqual(
            cm_b.post(f"/api/dms/claims/{claim.data['id']}/resolve/", {'status': 'Rejected'}, format='json').status_code,
            404,
        )
        self.assertEqual(
            dist_b.post(f"/api/dms/transfers/requests/{tr.data['id']}/approve/", {}, format='json').status_code,
            404,
        )

    def test_territory_requires_explicit_city_without_silent_inference(self):
        # Missing city in API rejected (400)
        bad = self.admin_a.post(
            '/api/dms/territories/',
            {'name': 'Bombay Central', 'region': 'Maharashtra'},
            format='json',
        )
        self.assertEqual(bad.status_code, 400)
        blank = self.admin_a.post(
            '/api/dms/territories/',
            {'name': 'Bombay Central', 'region': 'Maharashtra', 'city': '   '},
            format='json',
        )
        self.assertEqual(blank.status_code, 400)

        # Model save does NOT silently populate city from name; clean() raises ValidationError
        comp = Company.objects.first()
        ter = Territory(company=comp, name='Bombay Central', region='Maharashtra')
        with self.assertRaises(DjangoValidationError):
            ter.clean()
        ter.save()
        ter.refresh_from_db()
        self.assertEqual(ter.city, '')

    def test_all_seven_roles_bootstrap_scoping_and_endpoint_permissions(self):
        roles_by_name = {r.name: r.id for r in Role.objects.all()}

        # Build two territories + two distributors (D1 & D2) in Company A
        t1 = self.admin_a.post('/api/dms/territories/', {'name': 'Pune North', 'region': 'Maharashtra', 'city': 'Pune'}, format='json').data['id']
        t2 = self.admin_a.post('/api/dms/territories/', {'name': 'Nashik Central', 'region': 'Maharashtra', 'city': 'Nashik'}, format='json').data['id']
        d1 = self.admin_a.post('/api/dms/distributors/', {
            'territory': t1, 'code': 'DIS-R1', 'name': 'Dist One', 'gst_no': '27AAA1',
            'address': 'Pune', 'contact_person': 'P1', 'phone': '9811111101', 'credit_limit': 200000,
        }, format='json').data['id']
        d2 = self.admin_a.post('/api/dms/distributors/', {
            'territory': t2, 'code': 'DIS-R2', 'name': 'Dist Two', 'gst_no': '27AAA2',
            'address': 'Nashik', 'contact_person': 'P2', 'phone': '9811111102', 'credit_limit': 200000,
        }, format='json').data['id']
        self.admin_a.patch(f'/api/dms/distributors/{d1}/status/', {'status': 'Active'}, format='json')
        self.admin_a.patch(f'/api/dms/distributors/{d2}/status/', {'status': 'Active'}, format='json')

        cat = self.admin_a.post('/api/dms/categories/', {'name': 'Vitamins'}, format='json').data['id']
        prod = self.admin_a.post('/api/dms/products/', {
            'category': cat, 'sku': 'VIT-001', 'name': 'Vitamin D3', 'hsn': '3004', 'unit': 'Box',
            'pack_size': '10s', 'mrp': '100.00', 'pts': '70.00', 'ptr': '85.00', 'tax_rate': '12.00', 'reorder_level': 5,
        }, format='json').data['id']

        # Create 7 role accounts (Distributor/Salesman linked to D1)
        cm = self.admin_a.post('/api/auth/users/', {'name': 'CM User', 'email': 'role.cm@a.com', 'phone': '9800000001', 'role_id': roles_by_name['Company Manager'], 'password': 'RolePass#1'}, format='json').data['id']
        dist_u = self.admin_a.post('/api/auth/users/', {'name': 'Dist1 User', 'email': 'role.d1@a.com', 'phone': '9800000002', 'role_id': roles_by_name['Distributor'], 'password': 'RolePass#1', 'linked_distributor_id': d1}, format='json').data['id']
        sales_u = self.admin_a.post('/api/auth/users/', {'name': 'Sales1 User', 'email': 'role.s1@a.com', 'phone': '9800000003', 'role_id': roles_by_name['Salesman'], 'password': 'RolePass#1', 'linked_distributor_id': d1}, format='json').data['id']
        acc_u = self.admin_a.post('/api/auth/users/', {'name': 'Acc User', 'email': 'role.acc@a.com', 'phone': '9800000004', 'role_id': roles_by_name['Accountant'], 'password': 'RolePass#1'}, format='json').data['id']
        del_u = self.admin_a.post('/api/auth/users/', {'name': 'Del User', 'email': 'role.del@a.com', 'phone': '9800000005', 'role_id': roles_by_name['Delivery Staff'], 'password': 'RolePass#1'}, format='json').data['id']
        dist2_u = self.admin_a.post('/api/auth/users/', {'name': 'Dist2 User', 'email': 'role.d2@a.com', 'phone': '9800000006', 'role_id': roles_by_name['Distributor'], 'password': 'RolePass#1', 'linked_distributor_id': d2}, format='json').data['id']
        self.assertTrue(all([cm, dist_u, sales_u, acc_u, del_u, dist2_u]))

        c_cm = self._login_as('role.cm@a.com', 'RolePass#1')
        c_d1 = self._login_as('role.d1@a.com', 'RolePass#1')
        c_d2 = self._login_as('role.d2@a.com', 'RolePass#1')
        c_s1 = self._login_as('role.s1@a.com', 'RolePass#1')
        c_acc = self._login_as('role.acc@a.com', 'RolePass#1')
        c_del = self._login_as('role.del@a.com', 'RolePass#1')

        # Add Beat & Retailers R1 (D1) & R2 (D2)
        b1 = c_d1.post('/api/dms/beats/', {'name': 'Beat D1', 'route': 'R1 Route', 'salesman': sales_u}, format='json').data['id']
        b2 = c_d2.post('/api/dms/beats/', {'name': 'Beat D2', 'route': 'R2 Route', 'salesman': sales_u}, format='json').data['id']
        r1 = c_d1.post('/api/dms/retailers/', {'distributor': d1, 'beat': b1, 'name': 'Shop One', 'type': 'Chemist', 'address': 'Pune', 'phone': '9811112201', 'credit_limit': 10000}, format='json').data['id']
        r2 = c_d2.post('/api/dms/retailers/', {'distributor': d2, 'beat': b2, 'name': 'Shop Two', 'type': 'Chemist', 'address': 'Nashik', 'phone': '9811112202', 'credit_limit': 10000}, format='json').data['id']
        self.admin_a.post('/api/auth/users/', {'name': 'Ret1 User', 'email': 'role.r1@a.com', 'phone': '9800000007', 'role_id': roles_by_name['Retailer'], 'password': 'RolePass#1', 'linked_distributor_id': d1, 'linked_retailer_id': r1}, format='json')
        self.admin_a.post('/api/auth/users/', {'name': 'Ret2 User', 'email': 'role.r2@a.com', 'phone': '9800000008', 'role_id': roles_by_name['Retailer'], 'password': 'RolePass#1', 'linked_distributor_id': d2, 'linked_retailer_id': r2}, format='json')
        c_r1 = self._login_as('role.r1@a.com', 'RolePass#1')
        c_r2 = self._login_as('role.r2@a.com', 'RolePass#1')

        # Add Stock Batch + Claim + Primary & Secondary Orders for both D1 & D2
        c_d1.post('/api/dms/batches/', {'product': prod, 'batch_no': 'BD1', 'expiry': self.next_year, 'qty': 30}, format='json')
        c_d2.post('/api/dms/batches/', {'product': prod, 'batch_no': 'BD2', 'expiry': self.next_year, 'qty': 30}, format='json')
        c_d1.post('/api/dms/claims/', {'type': 'Damaged', 'amount': '100.00', 'reason': 'D1 claim'}, format='json')
        c_d2.post('/api/dms/claims/', {'type': 'Damaged', 'amount': '200.00', 'reason': 'D2 claim'}, format='json')

        so1 = c_s1.post('/api/dms/orders/', {'type': 'S', 'retailer_id': r1, 'items': [{'product_id': prod, 'qty': 2}]}, format='json').data['id']
        so2 = c_r2.post('/api/dms/orders/', {'type': 'S', 'retailer_id': r2, 'items': [{'product_id': prod, 'qty': 2}]}, format='json').data['id']
        c_d1.post(f'/api/dms/orders/{so1}/bill-dispatch/', {'driver_id': del_u}, format='json')
        c_d2.post(f'/api/dms/orders/{so2}/bill-dispatch/', {'driver_id': del_u}, format='json')

        # 1. Super Admin: users/distributors/products/reports allowed; secondary billing/deliveries/stock-ops denied
        self.assertEqual(self.admin_a.get('/api/auth/users/').status_code, 200)
        self.assertEqual(self.admin_a.get('/api/dms/territories/').status_code, 200)
        self.assertEqual(self.admin_a.get('/api/dms/reports/summary/').status_code, 200)
        self.assertEqual(self.admin_a.get('/api/dms/claims/').status_code, 403)
        self.assertEqual(self.admin_a.get('/api/dms/dispatches/').status_code, 403)
        self.assertEqual(self.admin_a.get('/api/dms/orders/').status_code, 403)
        boot_sa = self.admin_a.get('/api/dms/bootstrap/').data
        self.assertGreaterEqual(len(boot_sa['users']), 7)
        self.assertEqual(len(boot_sa['claims']), 0)
        self.assertEqual(len(boot_sa['dispatches']), 0)
        self.assertEqual(len(boot_sa['orders']), 0)

        # 2. Company Manager: distributors/products/primary orders/claims allowed; user admin & secondary billing denied
        self.assertEqual(c_cm.get('/api/dms/distributors/').status_code, 200)
        self.assertEqual(c_cm.get('/api/dms/claims/').status_code, 200)
        self.assertEqual(c_cm.get('/api/auth/users/').status_code, 403)
        self.assertEqual(c_cm.get('/api/dms/dispatches/').status_code, 403)
        boot_cm = c_cm.get('/api/dms/bootstrap/').data
        self.assertEqual(len(boot_cm['users']), 1)  # only self
        self.assertEqual(len(boot_cm['dispatches']), 0)
        self.assertTrue(all(o['type'] == 'P' for o in boot_cm['orders']))

        # 3. Distributor (D1): sees ONLY D1 entities in bootstrap & endpoints; denied D2 & admin users
        self.assertEqual(c_d1.get('/api/dms/batches/').status_code, 200)
        self.assertEqual(c_d1.get('/api/dms/transfers/stock-board/').status_code, 200)
        self.assertEqual(c_d1.get('/api/auth/users/').status_code, 403)
        self.assertEqual(c_d1.get('/api/dms/reports/summary/').status_code, 403)
        self.assertEqual(c_d1.post(f'/api/dms/orders/{so2}/bill-dispatch/', {}, format='json').status_code, 404)
        boot_d1 = c_d1.get('/api/dms/bootstrap/').data
        self.assertEqual({b['distributor_id'] for b in boot_d1['batches']}, {d1})
        self.assertEqual({c['distributor_id'] for c in boot_d1['claims']}, {d1})
        self.assertEqual({r['distributor_id'] for r in boot_d1['retailers']}, {d1})
        self.assertEqual({d['id'] for d in boot_d1['distributors']}, {d1})

        # 4. Salesman (D1): sees ONLY D1 shops & secondary orders; denied batches, claims, dispatches, reports
        self.assertEqual(c_s1.get('/api/dms/retailers/').status_code, 200)
        self.assertEqual(c_s1.get('/api/dms/beats/').status_code, 200)
        self.assertEqual(c_s1.get('/api/dms/batches/').status_code, 403)
        self.assertEqual(c_s1.get('/api/dms/claims/').status_code, 403)
        self.assertEqual(c_s1.get('/api/dms/dispatches/').status_code, 403)
        self.assertEqual(c_s1.get('/api/dms/reports/summary/').status_code, 403)
        boot_s1 = c_s1.get('/api/dms/bootstrap/').data
        self.assertEqual({r['id'] for r in boot_s1['retailers']}, {r1})
        self.assertEqual(len(boot_s1['batches']), 0)
        self.assertEqual(len(boot_s1['claims']), 0)

        # 5. Retailer (R1): sees ONLY R1 shop & R1 invoices/orders; denied R2 order placement, stock, claims, reports
        self.assertEqual(c_r1.get('/api/dms/products/').status_code, 200)
        self.assertEqual(c_r1.get('/api/dms/invoices/').status_code, 200)
        self.assertEqual(c_r1.post('/api/dms/orders/', {'type': 'S', 'retailer_id': r2, 'items': [{'product_id': prod, 'qty': 1}]}, format='json').status_code, 403)
        self.assertEqual(c_r1.get('/api/dms/batches/').status_code, 403)
        self.assertEqual(c_r1.get('/api/dms/dispatches/').status_code, 403)
        self.assertEqual(c_r1.get('/api/dms/reports/summary/').status_code, 403)
        boot_r1 = c_r1.get('/api/dms/bootstrap/').data
        self.assertEqual({r['id'] for r in boot_r1['retailers']}, {r1})
        self.assertEqual({o['retailer_id'] for o in boot_r1['orders']}, {r1})
        self.assertEqual({i['retailer_id'] for i in boot_r1['invoices']}, {r1})
        self.assertEqual(len(boot_r1['batches']), 0)

        # 6. Accountant: sees invoices, payments, credit notes, reports; denied orders, retailers, batches, dispatches
        self.assertEqual(c_acc.get('/api/dms/invoices/').status_code, 200)
        self.assertEqual(c_acc.get('/api/dms/payments/').status_code, 200)
        self.assertEqual(c_acc.get('/api/dms/credit-notes/').status_code, 200)
        self.assertEqual(c_acc.get('/api/dms/reports/summary/').status_code, 200)
        self.assertEqual(c_acc.get('/api/dms/orders/').status_code, 403)
        self.assertEqual(c_acc.get('/api/dms/retailers/').status_code, 403)
        self.assertEqual(c_acc.get('/api/dms/batches/').status_code, 403)
        self.assertEqual(c_acc.get('/api/dms/dispatches/').status_code, 403)
        boot_acc = c_acc.get('/api/dms/bootstrap/').data
        self.assertEqual(len(boot_acc['orders']), 0)
        self.assertEqual(len(boot_acc['retailers']), 0)
        self.assertEqual(len(boot_acc['batches']), 0)
        self.assertEqual(len(boot_acc['dispatches']), 0)

        # 7. Delivery Staff: sees ONLY dispatches; denied invoices, orders, products, categories, territories, beats, retailers, reports
        self.assertEqual(c_del.get('/api/dms/dispatches/').status_code, 200)
        self.assertEqual(c_del.get('/api/dms/invoices/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/payments/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/orders/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/products/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/categories/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/territories/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/beats/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/retailers/').status_code, 403)
        self.assertEqual(c_del.get('/api/dms/reports/summary/').status_code, 403)
        boot_del = c_del.get('/api/dms/bootstrap/').data
        self.assertGreaterEqual(len(boot_del['dispatches']), 1)
        self.assertEqual(len(boot_del['invoices']), 0)
        self.assertEqual(len(boot_del['payments']), 0)
        self.assertEqual(len(boot_del['orders']), 0)
        self.assertEqual(len(boot_del['products']), 0)
        self.assertEqual(len(boot_del['retailers']), 0)
        self.assertEqual(len(boot_del['batches']), 0)

    def test_step1_safe_integer_parsing_and_beat_salesman_role_validation(self):
        roles_by_name = {r.name: r.id for r in Role.objects.all()}

        # Set up Company A territory, distributor, category, product, users, retailer
        t_a = self.admin_a.post('/api/dms/territories/', {'name': 'Pune North', 'region': 'Maharashtra', 'city': 'Pune'}, format='json').data['id']
        d_a = self.admin_a.post('/api/dms/distributors/', {
            'territory': t_a, 'code': 'DIS-S1', 'name': 'Dist Step1', 'gst_no': '27S1',
            'address': 'Pune', 'contact_person': 'K', 'phone': '9811113301', 'credit_limit': 100000,
        }, format='json').data['id']
        self.admin_a.patch(f'/api/dms/distributors/{d_a}/status/', {'status': 'Active'}, format='json')

        cat_a = self.admin_a.post('/api/dms/categories/', {'name': 'Care'}, format='json').data['id']
        prod_a = self.admin_a.post('/api/dms/products/', {
            'category': cat_a, 'sku': 'CARE-1', 'name': 'Bandage', 'hsn': '3005', 'unit': 'Box',
            'pack_size': '10s', 'mrp': '50.00', 'pts': '30.00', 'ptr': '40.00', 'tax_rate': '12.00', 'reorder_level': 5,
        }, format='json').data['id']

        dist_u = self.admin_a.post('/api/auth/users/', {'name': 'Dist Step1 User', 'email': 's1.dist@a.com', 'phone': '9811113302', 'role_id': roles_by_name['Distributor'], 'password': 'Step1Pass#2026', 'linked_distributor_id': d_a}, format='json').data['id']
        sales_u = self.admin_a.post('/api/auth/users/', {'name': 'Sales Step1 User', 'email': 's1.sales@a.com', 'phone': '9811113303', 'role_id': roles_by_name['Salesman'], 'password': 'Step1Pass#2026', 'linked_distributor_id': d_a}, format='json').data['id']
        acc_u = self.admin_a.post('/api/auth/users/', {'name': 'Acc Step1 User', 'email': 's1.acc@a.com', 'phone': '9811113304', 'role_id': roles_by_name['Accountant'], 'password': 'Step1Pass#2026'}, format='json').data['id']

        # Company B Salesman for cross-company Beat check
        sales_b_u = self.admin_b.post('/api/auth/users/', {'name': 'Sales B User', 'email': 's1.sales@b.com', 'phone': '9822223303', 'role_id': roles_by_name['Salesman'], 'password': 'Step1Pass#2026'}, format='json').data['id']

        c_dist = self._login_as('s1.dist@a.com', 'Step1Pass#2026')
        c_sales = self._login_as('s1.sales@a.com', 'Step1Pass#2026')
        c_acc = self._login_as('s1.acc@a.com', 'Step1Pass#2026')

        # 1. BeatSerializer: reject non-Salesman in same company (400) and Salesman from Company B (400)
        for bad_salesman in (acc_u, dist_u, sales_b_u):
            bad_beat = c_dist.post('/api/dms/beats/', {'name': 'Bad Beat', 'route': 'R1', 'salesman': bad_salesman}, format='json')
            self.assertEqual(bad_beat.status_code, 400)

        good_beat = c_dist.post('/api/dms/beats/', {'name': 'Valid Beat', 'route': 'R1', 'salesman': sales_u}, format='json')
        self.assertEqual(good_beat.status_code, 201)

        ret_a = c_dist.post('/api/dms/retailers/', {'distributor': d_a, 'beat': good_beat.data['id'], 'name': 'Shop S1', 'type': 'Chemist', 'address': 'Pune', 'phone': '9811113309', 'credit_limit': 20000}, format='json').data['id']
        c_dist.post('/api/dms/batches/', {'product': prod_a, 'batch_no': 'BS1', 'expiry': self.next_year, 'qty': 25}, format='json')
        so_a = c_sales.post('/api/dms/orders/', {'type': 'S', 'retailer_id': ret_a, 'items': [{'product_id': prod_a, 'qty': 2}]}, format='json').data['id']
        inv_lot = DistributorInventory.objects.get(distributor_id=d_a, original_batch_no='BS1')

        # 2. Invalid integer IDs across views MUST return HTTP 400 (not 500)
        self.assertEqual(c_dist.get('/api/dms/transfers/stock-board/?distributor_id=abc').status_code, 400)
        self.assertEqual(c_dist.get('/api/dms/transfers/stock-board/?product_id=abc').status_code, 400)
        self.assertEqual(c_dist.post('/api/dms/orders/', {'type': 'P', 'distributor_id': 'abc', 'items': [{'product_id': prod_a, 'qty': 1}]}, format='json').status_code, 400)
        self.assertEqual(c_sales.post('/api/dms/orders/', {'type': 'S', 'retailer_id': 'abc', 'items': [{'product_id': prod_a, 'qty': 1}]}, format='json').status_code, 400)
        self.assertEqual(c_dist.post(f'/api/dms/orders/{so_a}/bill-dispatch/', {'driver_id': 'abc'}, format='json').status_code, 400)
        self.assertEqual(c_acc.post('/api/dms/payments/', {'invoice_id': 'abc', 'mode': 'Cash', 'amount': '10.00'}, format='json').status_code, 400)
        self.assertEqual(c_dist.post('/api/dms/claims/', {'distributor_id': 'abc', 'type': 'Damaged', 'amount': '10.00', 'reason': 'x'}, format='json').status_code, 400)
        self.assertEqual(c_dist.post('/api/dms/transfers/demands/', {'product_id': 'abc', 'required_quantity': 5}, format='json').status_code, 400)
        self.assertEqual(c_dist.post('/api/dms/transfers/requests/', {'to_distributor_id': 'abc', 'source_inventory_id': inv_lot.id, 'requested_quantity': 2}, format='json').status_code, 400)
        self.assertEqual(c_dist.post('/api/dms/transfers/requests/', {'source_inventory_id': 'abc', 'requested_quantity': 2}, format='json').status_code, 400)
        self.assertEqual(c_dist.post('/api/dms/transfers/requests/', {'source_inventory_id': inv_lot.id, 'demand_id': 'abc', 'requested_quantity': 2}, format='json').status_code, 400)
