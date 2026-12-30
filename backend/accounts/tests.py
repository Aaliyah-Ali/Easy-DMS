from urllib.parse import parse_qs, urlparse
from unittest.mock import patch

from django.conf import settings
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.db import IntegrityError
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from config.settings import validate_production_security
from dms.models import AuditLog, Beat, Category, Distributor, Product, Retailer, Territory
from .models import ROLE_PERMISSIONS_MAP, Company, Role, User


class AccountsMultiCompanyTests(TestCase):
    def setUp(self):
        cache.clear()
        call_command('seed_roles')
        self.client_a = APIClient()
        self.client_b = APIClient()

    def tearDown(self):
        cache.clear()

    def _register_company(self, client, company_name, name, email, phone, password):
        return client.post(
            '/api/auth/register-company/',
            {
                'company_name': company_name,
                'name': name,
                'email': email,
                'phone': phone,
                'password': password,
                'address': f'{company_name} HQ',
            },
            format='json',
        )

    def test_seed_roles_exact_seven_roles_and_counts(self):
        expected = {
            'Super Admin': 8,
            'Company Manager': 9,
            'Distributor': 14,
            'Salesman': 7,
            'Retailer': 4,
            'Accountant': 4,
            'Delivery Staff': 2,
        }
        self.assertEqual(Role.objects.count(), 7)
        for role_name, perm_count in expected.items():
            role = Role.objects.get(name=role_name)
            self.assertEqual(len(role.permissions), perm_count)

    def test_multi_company_registration_argon2_and_user_isolation(self):
        res_a = self._register_company(
            self.client_a,
            'Alpha Healthcare Pvt Ltd',
            'Aarav Mehta',
            'admin.alpha@example.com',
            '9820001001',
            'AlphaPass#2026',
        )
        self.assertEqual(res_a.status_code, status.HTTP_201_CREATED)
        self.assertIn('access', res_a.data)
        self.assertIn('refresh', res_a.data)
        self.assertEqual(res_a.data['user']['role']['name'], 'Super Admin')
        self.assertNotIn('password', res_a.data['user'])
        self.assertNotIn('password_hash', res_a.data['user'])

        user_a = User.objects.get(email='admin.alpha@example.com')
        self.assertTrue(user_a.password.startswith('argon2$'))

        res_b = self._register_company(
            self.client_b,
            'Beta Wellness Ltd',
            'Bhavna Joshi',
            'admin.beta@example.com',
            '9820002001',
            'BetaPass#2026',
        )
        self.assertEqual(res_b.status_code, status.HTTP_201_CREATED)
        self.assertNotEqual(res_a.data['user']['company_id'], res_b.data['user']['company_id'])
        self.assertEqual(Company.objects.count(), 2)

        # Duplicate global email rejected even across companies
        dup_res = self._register_company(
            self.client_b,
            'Gamma Pharma',
            'Someone',
            'admin.alpha@example.com',
            '9820003001',
            'GammaPass#2026',
        )
        self.assertEqual(dup_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Auth headers for Company A & B
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {res_a.data['access']}")
        self.client_b.credentials(HTTP_AUTHORIZATION=f"Bearer {res_b.data['access']}")

        # Company A creates a Company Manager
        mgr_role = Role.objects.get(name='Company Manager')
        mgr_res = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Manager Alpha',
                'email': 'mgr.alpha@example.com',
                'phone': '9820001002',
                'role_id': mgr_role.id,
                'password': 'MgrPass#2026',
            },
            format='json',
        )
        self.assertEqual(mgr_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(mgr_res.data['company_id'], res_a.data['user']['company_id'])

        # Company B lists users -> sees ONLY Beta's Super Admin
        list_b = self.client_b.get('/api/auth/users/')
        self.assertEqual(list_b.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_b.data), 1)
        self.assertEqual(list_b.data[0]['email'], 'admin.beta@example.com')

        # Company B cannot access or edit Company A's user ID
        cross_get = self.client_b.get(f"/api/auth/users/{mgr_res.data['id']}/")
        self.assertEqual(cross_get.status_code, status.HTTP_404_NOT_FOUND)
        cross_patch = self.client_b.patch(
            f"/api/auth/users/{mgr_res.data['id']}/",
            {'status': 'inactive'},
            format='json',
        )
        self.assertEqual(cross_patch.status_code, status.HTTP_404_NOT_FOUND)

        # Non-Super Admin cannot manage users or update company profile
        mgr_login = APIClient().post(
            '/api/auth/login/',
            {'email': 'mgr.alpha@example.com', 'password': 'MgrPass#2026'},
            format='json',
        )
        self.assertEqual(mgr_login.status_code, status.HTTP_200_OK)
        mgr_client = APIClient()
        mgr_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_login.data['access']}")
        self.assertEqual(mgr_client.get('/api/auth/users/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            mgr_client.patch('/api/auth/company/', {'company_name': 'Hacked'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Deactivating user blocks login & refresh
        deact = self.client_a.patch(
            f"/api/auth/users/{mgr_res.data['id']}/",
            {'status': 'inactive'},
            format='json',
        )
        self.assertEqual(deact.status_code, status.HTTP_200_OK)
        inactive_login = APIClient().post(
            '/api/auth/login/',
            {'email': 'mgr.alpha@example.com', 'password': 'MgrPass#2026'},
            format='json',
        )
        self.assertEqual(inactive_login.status_code, status.HTTP_401_UNAUTHORIZED)
        inactive_refresh = APIClient().post(
            '/api/auth/refresh/',
            {'refresh': mgr_login.data['refresh']},
            format='json',
        )
        self.assertEqual(inactive_refresh.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_production_security_validation(self):
        strong_key = 'S' * 40
        strong_jwt = 'J' * 40
        valid_db = {'NAME': 'dms_db', 'USER': 'dms_app', 'PASSWORD': 'StrongDbPassword!', 'HOST': 'db.example.com'}

        # Valid production config passes
        validate_production_security(
            debug=False,
            secret_key=strong_key,
            jwt_signing_key=strong_jwt,
            allowed_hosts=['api.example.com'],
            cors_origins=['https://app.example.com'],
            db_config=valid_db,
        )

        # Insecure secret, weak JWT key, wildcard host, missing CORS, missing DB password all fail
        with self.assertRaises(ImproperlyConfigured):
            validate_production_security(
                debug=False,
                secret_key='django-insecure-weak-dev-secret-key-should-fail-in-prod',
                jwt_signing_key=strong_jwt,
                allowed_hosts=['api.example.com'],
                cors_origins=['https://app.example.com'],
                db_config=valid_db,
            )
        with self.assertRaises(ImproperlyConfigured):
            validate_production_security(
                debug=False,
                secret_key=strong_key,
                jwt_signing_key='short',
                allowed_hosts=['api.example.com'],
                cors_origins=['https://app.example.com'],
                db_config=valid_db,
            )
        with self.assertRaises(ImproperlyConfigured):
            validate_production_security(
                debug=False,
                secret_key=strong_key,
                jwt_signing_key=strong_jwt,
                allowed_hosts=['*'],
                cors_origins=['https://app.example.com'],
                db_config=valid_db,
            )
        with self.assertRaises(ImproperlyConfigured):
            validate_production_security(
                debug=False,
                secret_key=strong_key,
                jwt_signing_key=strong_jwt,
                allowed_hosts=['api.example.com'],
                cors_origins=[],
                db_config=valid_db,
            )
        with self.assertRaises(ImproperlyConfigured):
            validate_production_security(
                debug=False,
                secret_key=strong_key,
                jwt_signing_key=strong_jwt,
                allowed_hosts=['api.example.com'],
                cors_origins=['https://app.example.com'],
                db_config={**valid_db, 'PASSWORD': ''},
            )
        self.assertTrue(hasattr(settings, 'CORS_ALLOW_ALL_ORIGINS') and not settings.CORS_ALLOW_ALL_ORIGINS)

    def test_step1_validation_integer_parsing_and_company_profile(self):
        # 1. company_phone validation during company registration
        bad_phone_reg = self.client_a.post(
            '/api/auth/register-company/',
            {
                'company_name': 'Step1 Corp',
                'company_phone': '123',
                'name': 'Admin One',
                'email': 'step1.bad@example.com',
                'phone': '9820004001',
                'password': 'Step1Pass#2026',
            },
            format='json',
        )
        self.assertEqual(bad_phone_reg.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('company_phone', bad_phone_reg.data)

        blank_phone_reg = self.client_a.post(
            '/api/auth/register-company/',
            {
                'company_name': 'Step1 Fallback Co',
                'company_phone': '',
                'name': 'Admin Fallback',
                'email': 'step1.fallback@example.com',
                'phone': '9820004001',
                'password': 'Step1Pass#2026',
            },
            format='json',
        )
        self.assertEqual(blank_phone_reg.status_code, status.HTTP_201_CREATED)
        self.assertEqual(blank_phone_reg.data['company']['phone'], '9820004001')

        reg_a = self.client_a.post(
            '/api/auth/register-company/',
            {
                'company_name': 'Step1 Pharma Ltd',
                'company_phone': '+91 9820004002',
                'name': 'Admin One',
                'email': 'step1.a@example.com',
                'phone': '9820004001',
                'password': 'Step1Pass#2026',
            },
            format='json',
        )
        self.assertEqual(reg_a.status_code, status.HTTP_201_CREATED)
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_a.data['access']}")

        # 2. Invalid ?role_id= on GET /api/auth/users/ returns HTTP 400 (not 500)
        for bad_role_id in ('abc', '0', '-5', '1.5'):
            res_bad = self.client_a.get(f'/api/auth/users/?role_id={bad_role_id}')
            self.assertEqual(res_bad.status_code, status.HTTP_400_BAD_REQUEST)

        sa_role = Role.objects.get(name='Super Admin')
        valid_filter = self.client_a.get(f'/api/auth/users/?role_id={sa_role.id}')
        self.assertEqual(valid_filter.status_code, status.HTTP_200_OK)
        self.assertEqual(len(valid_filter.data), 1)

        # 3. CompanyProfileView GET, PATCH (valid + invalid fields), and unsupported PUT -> 405
        get_comp = self.client_a.get('/api/auth/company/')
        self.assertEqual(get_comp.status_code, status.HTTP_200_OK)
        self.assertEqual(get_comp.data['phone'], '+91 9820004002')

        ok_patch = self.client_a.patch(
            '/api/auth/company/',
            {
                'name': 'Step1 Pharma Updated',
                'phone': '9820004999',
                'gst_no': '27aaacs1234a1z5',
                'invoice_prefix': 'ST1-INV',
                'order_prefix': 'ST1-ORD',
                'default_credit_days': 0,
            },
            format='json',
        )
        self.assertEqual(ok_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_patch.data['gst_no'], '27AAACS1234A1Z5')
        self.assertEqual(ok_patch.data['invoice_prefix'], 'ST1-INV')
        self.assertEqual(ok_patch.data['default_credit_days'], 0)

        invalid_payloads = [
            {'name': '   '},
            {'company_name': ''},
            {'phone': '123'},
            {'phone': 'not-a-phone'},
            {'invoice_prefix': ''},
            {'invoice_prefix': 'INV 1'},
            {'order_prefix': ''},
            {'order_prefix': 'ORD@1'},
            {'default_credit_days': -1},
        ]
        for payload in invalid_payloads:
            bad_patch = self.client_a.patch('/api/auth/company/', payload, format='json')
            self.assertEqual(bad_patch.status_code, status.HTTP_400_BAD_REQUEST, f'Expected 400 for {payload}')

        put_res = self.client_a.put(
            '/api/auth/company/',
            {'name': 'Should Fail With 405'},
            format='json',
        )
        self.assertEqual(put_res.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

    def test_step2_role_entity_link_integrity_and_patch_role_changes(self):
        reg_a = self._register_company(
            self.client_a, 'Entity Rule Co A', 'Admin A', 's2.a@example.com', '9820005001', 'Step2Pass#2026'
        )
        reg_b = self._register_company(
            self.client_b, 'Entity Rule Co B', 'Admin B', 's2.b@example.com', '9820006001', 'Step2Pass#2026'
        )
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_a.data['access']}")
        comp_a = Company.objects.get(pk=reg_a.data['user']['company_id'])
        comp_b = Company.objects.get(pk=reg_b.data['user']['company_id'])
        roles = {r.name: r.id for r in Role.objects.all()}

        # Set up territories, distributors, beats & retailers in Company A and Company B
        ter_a = Territory.objects.create(company=comp_a, name='Pune W', region='MH', city='Pune')
        dist_a1 = Distributor.objects.create(
            company=comp_a, territory=ter_a, code='D-A1', name='Dist A1',
            address='Pune', contact_person='A1', phone='9820005011', status='Active',
        )
        dist_a2 = Distributor.objects.create(
            company=comp_a, territory=ter_a, code='D-A2', name='Dist A2',
            address='Pune', contact_person='A2', phone='9820005012', status='Active',
        )
        sales_dummy_a = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Seed Salesman A',
                'email': 's2.seed.sales@example.com',
                'phone': '9820005013',
                'role_id': roles['Salesman'],
                'password': 'Step2Pass#2026',
                'linked_distributor_id': dist_a1.id,
            },
            format='json',
        )
        self.assertEqual(sales_dummy_a.status_code, 201)
        beat_a = Beat.objects.create(company=comp_a, salesman_id=sales_dummy_a.data['id'], name='Beat A', route='R1')
        ret_a1 = Retailer.objects.create(
            distributor=dist_a1, beat=beat_a, name='Retailer A1', address='Pune', phone='9820005014'
        )
        ret_a2 = Retailer.objects.create(
            distributor=dist_a2, beat=beat_a, name='Retailer A2', address='Pune', phone='9820005015'
        )

        ter_b = Territory.objects.create(company=comp_b, name='Jaipur S', region='RJ', city='Jaipur')
        dist_b1 = Distributor.objects.create(
            company=comp_b, territory=ter_b, code='D-B1', name='Dist B1',
            address='Jaipur', contact_person='B1', phone='9820006011', status='Active',
        )

        # 1. Distributor with valid same-company link -> 201
        ok_dist = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Dist Valid',
                'email': 's2.dist.ok@example.com',
                'phone': '9820005021',
                'role_id': roles['Distributor'],
                'password': 'Step2Pass#2026',
                'linked_distributor_id': dist_a1.id,
            },
            format='json',
        )
        self.assertEqual(ok_dist.status_code, 201)

        # 2. Distributor with foreign-company distributor link -> 400
        bad_foreign_dist = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Dist Foreign',
                'email': 's2.dist.bad@example.com',
                'phone': '9820005022',
                'role_id': roles['Distributor'],
                'password': 'Step2Pass#2026',
                'linked_distributor_id': dist_b1.id,
            },
            format='json',
        )
        self.assertEqual(bad_foreign_dist.status_code, 400)

        # 3 & 4. Salesman valid dist link -> 201; Salesman with retailer link -> 400
        bad_sales_ret = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Sales Bad Ret',
                'email': 's2.sales.bad@example.com',
                'phone': '9820005023',
                'role_id': roles['Salesman'],
                'password': 'Step2Pass#2026',
                'linked_distributor_id': dist_a1.id,
                'linked_retailer_id': ret_a1.id,
            },
            format='json',
        )
        self.assertEqual(bad_sales_ret.status_code, 400)

        # 5, 6 & 7. Retailer: missing retailer -> 400; mismatched dist+ret -> 400; valid retailer -> 201
        bad_ret_missing = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Ret Missing',
                'email': 's2.ret.missing@example.com',
                'phone': '9820005024',
                'role_id': roles['Retailer'],
                'password': 'Step2Pass#2026',
            },
            format='json',
        )
        self.assertEqual(bad_ret_missing.status_code, 400)

        bad_ret_mismatch = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Ret Mismatch',
                'email': 's2.ret.mismatch@example.com',
                'phone': '9820005025',
                'role_id': roles['Retailer'],
                'password': 'Step2Pass#2026',
                'linked_distributor_id': dist_a2.id,
                'linked_retailer_id': ret_a1.id,
            },
            format='json',
        )
        self.assertEqual(bad_ret_mismatch.status_code, 400)

        ok_ret = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Ret Valid',
                'email': 's2.ret.ok@example.com',
                'phone': '9820005026',
                'role_id': roles['Retailer'],
                'password': 'Step2Pass#2026',
                'linked_retailer_id': ret_a1.id,
            },
            format='json',
        )
        self.assertEqual(ok_ret.status_code, 201)

        # 8. Accountant / Company Manager / Delivery Staff with irrelevant entity links -> 400
        for role_name in ('Accountant', 'Company Manager', 'Delivery Staff'):
            bad_non_ent = self.client_a.post(
                '/api/auth/users/',
                {
                    'name': f'Bad {role_name}',
                    'email': f's2.bad.{role_name.lower().replace(" ", "")}@example.com',
                    'phone': '9820005027',
                    'role_id': roles[role_name],
                    'password': 'Step2Pass#2026',
                    'linked_distributor_id': dist_a1.id,
                },
                format='json',
            )
            self.assertEqual(bad_non_ent.status_code, 400)

        # Super Admin cannot receive irrelevant entity links on self-PATCH either
        sa_id = reg_a.data['user']['id']
        bad_sa_link = self.client_a.patch(
            f'/api/auth/users/{sa_id}/',
            {'linked_distributor_id': dist_a1.id},
            format='json',
        )
        self.assertEqual(bad_sa_link.status_code, 400)

        # 9 & 10. PATCH role change clears obsolete links cleanly; invalid combined PATCH states return 400
        # Clearing linked_retailer on Retailer without changing role -> 400
        ret_id = ok_ret.data['id']
        self.assertEqual(
            self.client_a.patch(f'/api/auth/users/{ret_id}/', {'linked_retailer_id': None}, format='json').status_code,
            400,
        )
        # Setting mismatched linked_distributor_id on existing Retailer -> 400
        self.assertEqual(
            self.client_a.patch(f'/api/auth/users/{ret_id}/', {'linked_distributor_id': dist_a2.id}, format='json').status_code,
            400,
        )
        # Changing Retailer -> Salesman automatically clears obsolete linked_retailer
        ret_to_sales = self.client_a.patch(
            f'/api/auth/users/{ret_id}/',
            {'role_id': roles['Salesman']},
            format='json',
        )
        self.assertEqual(ret_to_sales.status_code, 200)
        self.assertIsNone(ret_to_sales.data['linked_retailer_id'])

        # Changing Distributor(D-A1) -> Retailer without supplying linked_retailer_id -> 400
        dist_u_id = ok_dist.data['id']
        self.assertEqual(
            self.client_a.patch(f'/api/auth/users/{dist_u_id}/', {'role_id': roles['Retailer']}, format='json').status_code,
            400,
        )
        # Changing Distributor(D-A1) -> Retailer(ret_a2 on D-A2) clears stale D-A1 link automatically
        dist_to_ret = self.client_a.patch(
            f'/api/auth/users/{dist_u_id}/',
            {'role_id': roles['Retailer'], 'linked_retailer_id': ret_a2.id},
            format='json',
        )
        self.assertEqual(dist_to_ret.status_code, 200)
        self.assertEqual(dist_to_ret.data['linked_retailer_id'], ret_a2.id)
        self.assertIsNone(dist_to_ret.data['linked_distributor_id'])

        # Changing Retailer -> Accountant clears linked_retailer & linked_distributor cleanly
        ret_to_acc = self.client_a.patch(
            f'/api/auth/users/{dist_u_id}/',
            {'role_id': roles['Accountant']},
            format='json',
        )
        self.assertEqual(ret_to_acc.status_code, 200)
        self.assertIsNone(ret_to_acc.data['linked_retailer_id'])
        self.assertIsNone(ret_to_acc.data['linked_distributor_id'])

    def test_step2_cli_create_superuser_permissions_without_seed_roles(self):
        # Remove Super Admin role completely to simulate CLI runs before seed_roles
        User.objects.all().delete()
        Role.objects.filter(name='Super Admin').delete()
        self.assertFalse(Role.objects.filter(name='Super Admin').exists())

        su = User.objects.create_superuser(
            email='cli.super@example.com',
            password='CliSuperPass#2026',
            name='CLI Admin',
            phone='9820007001',
        )
        self.assertTrue(su.password.startswith('argon2$'))
        self.assertEqual(su.role.permissions, ROLE_PERMISSIONS_MAP['Super Admin'])

        # CLI-created superuser can authenticate and use Super Admin endpoints immediately
        login = APIClient().post(
            '/api/auth/login/',
            {'email': 'cli.super@example.com', 'password': 'CliSuperPass#2026'},
            format='json',
        )
        self.assertEqual(login.status_code, status.HTTP_200_OK)
        cli_client = APIClient()
        cli_client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
        self.assertEqual(cli_client.get('/api/auth/users/').status_code, status.HTTP_200_OK)

    def test_step2_company_code_concurrency_and_existing_preservation(self):
        # Create an existing legacy-coded company and CMP-001 company
        c_legacy = Company.objects.create(name='Legacy Corp', code='LEGACY-99', phone='9820008001')
        reg_1 = self._register_company(
            self.client_a, 'Concurrent One', 'Admin C1', 'c1@example.com', '9820008002', 'ConcPass#2026'
        )
        self.assertEqual(reg_1.status_code, status.HTTP_201_CREATED)
        code_1 = reg_1.data['company']['code']
        self.assertRegex(code_1, r'^CMP-\d{3,}$')

        # Simulate concurrent IntegrityError collision on first Company.objects.create attempt
        real_create = Company.objects.create
        calls = {'n': 0}

        def collide_once(*args, **kwargs):
            calls['n'] += 1
            if calls['n'] == 1:
                raise IntegrityError("Duplicate entry for key 'companies.code'")
            return real_create(*args, **kwargs)

        with patch.object(Company.objects, 'create', side_effect=collide_once):
            reg_2 = self._register_company(
                self.client_b, 'Concurrent Two', 'Admin C2', 'c2@example.com', '9820008003', 'ConcPass#2026'
            )

        self.assertEqual(reg_2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(calls['n'], 2)
        code_2 = reg_2.data['company']['code']
        self.assertRegex(code_2, r'^CMP-\d{3,}$')
        self.assertNotEqual(code_1, code_2)

        c_legacy.refresh_from_db()
        self.assertEqual(c_legacy.code, 'LEGACY-99')
        self.assertTrue(User.objects.get(email='c2@example.com').password.startswith('argon2$'))

    def test_step3_super_admin_audit_logging_and_option_a_login_isolation(self):
        # 1. Company registration creates 'Company Registered' audit log
        reg_a = self._register_company(
            self.client_a, 'Audit Corp A', 'Admin Audit A', 'audit.a@example.com', '9820009001', 'AuditPass#2026'
        )
        reg_b = self._register_company(
            self.client_b, 'Audit Corp B', 'Admin Audit B', 'audit.b@example.com', '9820009002', 'AuditPass#2026'
        )
        self.assertEqual(reg_a.status_code, status.HTTP_201_CREATED)
        self.assertEqual(reg_b.status_code, status.HTTP_201_CREATED)
        comp_a_id = reg_a.data['user']['company_id']
        comp_b_id = reg_b.data['user']['company_id']

        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='Company Registered').exists()
        )
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_a.data['access']}")
        self.client_b.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_b.data['access']}")

        # 2 & 3. Successful login creates 'User Login'; failed login logs only for existing company user (Option A)
        ok_login = APIClient().post(
            '/api/auth/login/',
            {'email': 'audit.a@example.com', 'password': 'AuditPass#2026'},
            format='json',
        )
        self.assertEqual(ok_login.status_code, status.HTTP_200_OK)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Login').exists()
        )

        logs_before_unknown = AuditLog.objects.count()
        unknown_fail = APIClient().post(
            '/api/auth/login/',
            {'email': 'nobody@unknown-domain.com', 'password': 'WrongPassword1!'},
            format='json',
        )
        self.assertEqual(unknown_fail.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(AuditLog.objects.count(), logs_before_unknown)

        known_fail = APIClient().post(
            '/api/auth/login/',
            {'email': 'audit.a@example.com', 'password': 'WrongPassword1!'},
            format='json',
        )
        self.assertEqual(known_fail.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Login Failed').exists()
        )

        # 4. User creation, ordinary update (with password), role change, deactivation, activation
        roles = {r.name: r.id for r in Role.objects.all()}
        created_u = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Staff Audit',
                'email': 'staff.audit@example.com',
                'phone': '9820009003',
                'role_id': roles['Accountant'],
                'password': 'StaffSecret#99',
            },
            format='json',
        )
        self.assertEqual(created_u.status_code, status.HTTP_201_CREATED)
        uid = created_u.data['id']
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Created').exists()
        )

        upd_u = self.client_a.patch(
            f'/api/auth/users/{uid}/',
            {'name': 'Staff Audit Updated', 'password': 'NewStaffSecret#99'},
            format='json',
        )
        self.assertEqual(upd_u.status_code, status.HTTP_200_OK)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Updated').exists()
        )

        role_chg = self.client_a.patch(
            f'/api/auth/users/{uid}/',
            {'role_id': roles['Company Manager']},
            format='json',
        )
        self.assertEqual(role_chg.status_code, status.HTTP_200_OK)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Role Changed').exists()
        )

        deact = self.client_a.patch(
            f'/api/auth/users/{uid}/',
            {'status': 'inactive'},
            format='json',
        )
        self.assertEqual(deact.status_code, status.HTTP_200_OK)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Deactivated').exists()
        )

        react = self.client_a.patch(
            f'/api/auth/users/{uid}/',
            {'status': 'active'},
            format='json',
        )
        self.assertEqual(react.status_code, status.HTTP_200_OK)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='User Activated').exists()
        )

        # 5. Company settings update creates 'Company Settings Updated' audit event
        patch_comp = self.client_a.patch(
            '/api/auth/company/',
            {'invoice_prefix': 'AUD-INV', 'default_credit_days': 45},
            format='json',
        )
        self.assertEqual(patch_comp.status_code, status.HTTP_200_OK)
        self.assertTrue(
            AuditLog.objects.filter(company_id=comp_a_id, action='Company Settings Updated').exists()
        )

        # 6. Security check: audit details NEVER contain passwords, argon2 hashes, or JWT tokens
        all_details = ' '.join(AuditLog.objects.values_list('details', flat=True))
        for secret in ('AuditPass#2026', 'StaffSecret#99', 'NewStaffSecret#99', 'WrongPassword1!', 'argon2$', reg_a.data['access'], ok_login.data['refresh']):
            self.assertNotIn(secret, all_details)

        # 9. Tenant isolation: Company B /api/dms/audit-logs/ never returns Company A audit events
        b_logs = self.client_b.get('/api/dms/audit-logs/')
        self.assertEqual(b_logs.status_code, status.HTTP_200_OK)
        self.assertTrue(all(row['company_id'] == comp_b_id for row in b_logs.data))
        self.assertFalse(any('audit.a@example.com' in row['details'] or 'AUD-INV' in row['details'] for row in b_logs.data))

    def test_step3_transaction_rollback_login_resilience_and_strict_integrity_error(self):
        # Register a base company for mutation rollback & login tests
        reg_a = self._register_company(
            self.client_a, 'Txn Corp', 'Txn Admin', 'txn.a@example.com', '9820009101', 'TxnPass#2026'
        )
        self.assertEqual(reg_a.status_code, status.HTTP_201_CREATED)
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_a.data['access']}")
        comp_a_id = reg_a.data['user']['company_id']
        roles = {r.name: r.id for r in Role.objects.all()}

        # 7a. Registration rolls back atomically if audit write fails
        comp_count_before = Company.objects.count()
        with patch('dms.services.push_audit_log', side_effect=RuntimeError('Simulated audit failure')):
            with self.assertRaises(RuntimeError):
                self._register_company(
                    self.client_b, 'Rollback Co', 'RB Admin', 'rb.co@example.com', '9820009102', 'TxnPass#2026'
                )
        self.assertEqual(Company.objects.count(), comp_count_before)
        self.assertFalse(User.objects.filter(email='rb.co@example.com').exists())

        # 7b. User creation rolls back atomically if audit write fails
        with patch('accounts.views.push_audit_log', side_effect=RuntimeError('Simulated audit failure')):
            with self.assertRaises(RuntimeError):
                self.client_a.post(
                    '/api/auth/users/',
                    {
                        'name': 'Rolled Back User',
                        'email': 'rb.user@example.com',
                        'phone': '9820009103',
                        'role_id': roles['Accountant'],
                        'password': 'TxnPass#2026',
                    },
                    format='json',
                )
        self.assertFalse(User.objects.filter(email='rb.user@example.com').exists())

        # 7c. Company settings update rolls back atomically if audit write fails
        orig_prefix = Company.objects.get(pk=comp_a_id).invoice_prefix
        with patch('accounts.views.push_audit_log', side_effect=RuntimeError('Simulated audit failure')):
            with self.assertRaises(RuntimeError):
                self.client_a.patch(
                    '/api/auth/company/',
                    {'invoice_prefix': 'SHOULD-ROLLBACK'},
                    format='json',
                )
        self.assertEqual(Company.objects.get(pk=comp_a_id).invoice_prefix, orig_prefix)

        # 8. Login succeeds cleanly even when push_audit_log fails (logged server-side cleanly)
        with patch('accounts.views.push_audit_log', side_effect=RuntimeError('Audit DB hiccup')):
            with self.assertLogs('accounts.views', level='ERROR') as captured_logs:
                login_res = APIClient().post(
                    '/api/auth/login/',
                    {'email': 'txn.a@example.com', 'password': 'TxnPass#2026'},
                    format='json',
                )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        self.assertIn('access', login_res.data)
        self.assertTrue(any('Failed to record login audit event' in msg for msg in captured_logs.output))

        # 10. Unrelated IntegrityError is NOT swallowed/retried by company-code loop
        calls = {'n': 0}

        def fail_non_code(*args, **kwargs):
            calls['n'] += 1
            raise IntegrityError("Column 'name' cannot be null")

        with patch.object(Company.objects, 'create', side_effect=fail_non_code):
            with self.assertRaises(IntegrityError):
                self._register_company(
                    self.client_b, 'Non Code Err Co', 'Err Admin', 'err@example.com', '9820009109', 'TxnPass#2026'
                )
        self.assertEqual(calls['n'], 1)

    def test_step4_auth_rate_throttling_and_non_throttled_dms(self):
        reg = self._register_company(
            self.client_a, 'Throttle Co', 'Throttle Admin', 'throttle@example.com', '9820010001', 'ThrottlePass#2026'
        )
        self.assertEqual(reg.status_code, status.HTTP_201_CREATED)
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg.data['access']}")

        # Normal DMS bootstrap / CRUD endpoints are NOT throttled
        for _ in range(15):
            self.assertEqual(self.client_a.get('/api/dms/bootstrap/').status_code, status.HTTP_200_OK)

        # Login: 10/min -> 11th hits 429
        cache.clear()
        for _ in range(10):
            r = APIClient().post('/api/auth/login/', {'email': 'throttle@example.com', 'password': 'WrongPassword!'}, format='json')
            self.assertEqual(r.status_code, status.HTTP_401_UNAUTHORIZED)
        r_11 = APIClient().post('/api/auth/login/', {'email': 'throttle@example.com', 'password': 'WrongPassword!'}, format='json')
        self.assertEqual(r_11.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

        # Registration: 5/hour -> 6th hits 429
        cache.clear()
        for i in range(5):
            r = APIClient().post('/api/auth/register-company/', {'email': 'invalid'}, format='json')
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, f'attempt {i}')
        r_reg6 = APIClient().post('/api/auth/register-company/', {'email': 'invalid'}, format='json')
        self.assertEqual(r_reg6.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

        # Refresh: 30/min -> 31st hits 429
        cache.clear()
        for _ in range(30):
            r = APIClient().post('/api/auth/refresh/', {'refresh': reg.data['refresh']}, format='json')
            self.assertEqual(r.status_code, status.HTTP_200_OK)
        r_ref31 = APIClient().post('/api/auth/refresh/', {'refresh': reg.data['refresh']}, format='json')
        self.assertEqual(r_ref31.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

        # Forgot Password: 5/hour -> 6th hits 429
        cache.clear()
        for _ in range(5):
            r = APIClient().post('/api/auth/forgot-password/', {'email': 'unknown@example.com'}, format='json')
            self.assertEqual(r.status_code, status.HTTP_200_OK)
        r_fp6 = APIClient().post('/api/auth/forgot-password/', {'email': 'unknown@example.com'}, format='json')
        self.assertEqual(r_fp6.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_step4_change_password_audit_and_token_behavior(self):
        reg = self._register_company(
            self.client_a, 'Pwd Co', 'Pwd Admin', 'pwd.admin@example.com', '9820010101', 'OldAdminPass#1'
        )
        self.assertEqual(reg.status_code, status.HTTP_201_CREATED)
        old_access = reg.data['access']
        old_refresh = reg.data['refresh']
        self.client_a.credentials(HTTP_AUTHORIZATION=f'Bearer {old_access}')

        # Create an operational user (Accountant) to confirm any authenticated role can change own password
        acc_role = Role.objects.get(name='Accountant')
        self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Acc Pwd User',
                'email': 'pwd.acc@example.com',
                'phone': '9820010102',
                'role_id': acc_role.id,
                'password': 'OldAccPass#1',
            },
            format='json',
        )
        acc_login = APIClient().post('/api/auth/login/', {'email': 'pwd.acc@example.com', 'password': 'OldAccPass#1'}, format='json')
        acc_client = APIClient()
        acc_client.credentials(HTTP_AUTHORIZATION=f"Bearer {acc_login.data['access']}")
        self.assertEqual(
            acc_client.post('/api/auth/change-password/', {'current_password': 'OldAccPass#1', 'new_password': 'NewAccPass#2'}, format='json').status_code,
            status.HTTP_200_OK,
        )

        # Validation failures for Super Admin
        self.assertEqual(
            self.client_a.post('/api/auth/change-password/', {'current_password': 'WrongPassword!', 'new_password': 'NewAdminPass#2'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client_a.post('/api/auth/change-password/', {'current_password': 'OldAdminPass#1', 'new_password': 'OldAdminPass#1'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client_a.post('/api/auth/change-password/', {'current_password': 'OldAdminPass#1', 'new_password': '123'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Atomic rollback if audit write fails during change-password
        with patch('accounts.views.push_audit_log', side_effect=RuntimeError('Simulated DB error')):
            with self.assertRaises(RuntimeError):
                self.client_a.post('/api/auth/change-password/', {'current_password': 'OldAdminPass#1', 'new_password': 'NewAdminPass#2'}, format='json')
        self.assertTrue(User.objects.get(email='pwd.admin@example.com').check_password('OldAdminPass#1'))

        # Valid change password succeeds & records audit log without secrets
        ok_chg = self.client_a.post(
            '/api/auth/change-password/',
            {'current_password': 'OldAdminPass#1', 'new_password': 'NewAdminPass#2'},
            format='json',
        )
        self.assertEqual(ok_chg.status_code, status.HTTP_200_OK)
        admin_user = User.objects.get(email='pwd.admin@example.com')
        self.assertTrue(admin_user.password.startswith('argon2$'))
        self.assertTrue(admin_user.check_password('NewAdminPass#2'))
        self.assertTrue(
            AuditLog.objects.filter(company_id=admin_user.company_id, user_id=admin_user.id, action='Password Changed').exists()
        )
        all_details = ' '.join(AuditLog.objects.values_list('details', flat=True))
        for secret in ('OldAdminPass#1', 'NewAdminPass#2', 'OldAccPass#1', 'NewAccPass#2', 'argon2$'):
            self.assertNotIn(secret, all_details)

        # Token behavior under CHECK_REVOKE_TOKEN=True:
        # 1) Old access token is immediately rejected (401)
        self.assertEqual(self.client_a.get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)
        # 2) Pre-change refresh endpoint still mints a token carrying old hash_password claim (SimpleJWT TokenRefreshSerializer),
        #    and that newly refreshed access token is ALSO rejected (401) on protected APIs until fresh login!
        ref_res = APIClient().post('/api/auth/refresh/', {'refresh': old_refresh}, format='json')
        self.assertEqual(ref_res.status_code, status.HTTP_200_OK)
        stale_refreshed_client = APIClient()
        stale_refreshed_client.credentials(HTTP_AUTHORIZATION=f"Bearer {ref_res.data['access']}")
        self.assertEqual(stale_refreshed_client.get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)

        # 3) Fresh login with new password grants working access token
        fresh_login = APIClient().post('/api/auth/login/', {'email': 'pwd.admin@example.com', 'password': 'NewAdminPass#2'}, format='json')
        self.assertEqual(fresh_login.status_code, status.HTTP_200_OK)
        fresh_client = APIClient()
        fresh_client.credentials(HTTP_AUTHORIZATION=f"Bearer {fresh_login.data['access']}")
        self.assertEqual(fresh_client.get('/api/auth/me/').status_code, status.HTTP_200_OK)

    def test_step4_super_admin_dashboard_summary_and_isolation(self):
        reg_a = self._register_company(
            self.client_a, 'Dash Co A', 'Dash Admin A', 'dash.a@example.com', '9820010201', 'DashPass#2026'
        )
        reg_b = self._register_company(
            self.client_b, 'Dash Co B', 'Dash Admin B', 'dash.b@example.com', '9820010202', 'DashPass#2026'
        )
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_a.data['access']}")
        comp_a = Company.objects.get(pk=reg_a.data['user']['company_id'])
        comp_b = Company.objects.get(pk=reg_b.data['user']['company_id'])
        roles = {r.name: r.id for r in Role.objects.all()}

        # Populate Company A & Company B entities directly so counts are known and isolated
        ter_a1 = Territory.objects.create(company=comp_a, name='T-A1', region='MH', city='Pune')
        Territory.objects.create(company=comp_a, name='T-A2', region='MH', city='Mumbai')
        ter_b1 = Territory.objects.create(company=comp_b, name='T-B1', region='RJ', city='Jaipur')

        Distributor.objects.create(company=comp_a, territory=ter_a1, code='DA1', name='DA1', address='x', contact_person='x', phone='980001', status='Active')
        Distributor.objects.create(company=comp_a, territory=ter_a1, code='DA2', name='DA2', address='x', contact_person='x', phone='980002', status='Pending')
        Distributor.objects.create(company=comp_b, territory=ter_b1, code='DB1', name='DB1', address='x', contact_person='x', phone='980003', status='Active')

        cat_a = Category.objects.create(company=comp_a, name='Cat A')
        cat_b = Category.objects.create(company=comp_b, name='Cat B')
        Product.objects.create(company=comp_a, category=cat_a, sku='PA1', name='Prod A1', mrp=10, pts=8, ptr=9, tax_rate=12, status='Active')
        Product.objects.create(company=comp_a, category=cat_a, sku='PA2', name='Prod A2', mrp=20, pts=16, ptr=18, tax_rate=12, status='Inactive')
        Product.objects.create(company=comp_b, category=cat_b, sku='PB1', name='Prod B1', mrp=30, pts=25, ptr=27, tax_rate=12, status='Active')

        self.client_a.post(
            '/api/auth/users/',
            {'name': 'Mgr A', 'email': 'dash.cm@example.com', 'phone': '9820010203', 'role_id': roles['Company Manager'], 'password': 'DashPass#2026'},
            format='json',
        )
        self.client_a.post(
            '/api/auth/users/',
            {'name': 'Acc Inactive', 'email': 'dash.acc@example.com', 'phone': '9820010204', 'role_id': roles['Accountant'], 'password': 'DashPass#2026', 'status': 'inactive'},
            format='json',
        )

        # Non-Super-Admin gets 403 on dashboard-summary
        cm_login = APIClient().post('/api/auth/login/', {'email': 'dash.cm@example.com', 'password': 'DashPass#2026'}, format='json')
        cm_client = APIClient()
        cm_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cm_login.data['access']}")
        self.assertEqual(cm_client.get('/api/auth/dashboard-summary/').status_code, status.HTTP_403_FORBIDDEN)

        # Super Admin gets exact Company A stats with zero Company B leakage
        summary = self.client_a.get('/api/auth/dashboard-summary/')
        self.assertEqual(summary.status_code, status.HTTP_200_OK)
        self.assertEqual(summary.data['company']['id'], comp_a.id)
        self.assertEqual(summary.data['users']['total'], 3)
        self.assertEqual(summary.data['users']['active'], 2)
        self.assertEqual(summary.data['users']['inactive'], 1)
        self.assertEqual(len(summary.data['users']['by_role']), 7)
        self.assertEqual(summary.data['distributors'], {'total': 2, 'active': 1, 'pending': 1, 'suspended': 0, 'blocked': 0})
        self.assertEqual(summary.data['territories_total'], 2)
        self.assertEqual(summary.data['products'], {'total': 2, 'active': 1, 'inactive': 1})
        self.assertTrue(all(log['company_id'] == comp_a.id for log in summary.data['recent_audit_logs']))

        # Symmetric check: Company B Super Admin sees only Company B stats & audit logs
        self.client_b.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_b.data['access']}")
        summary_b = self.client_b.get('/api/auth/dashboard-summary/')
        self.assertEqual(summary_b.status_code, status.HTTP_200_OK)
        self.assertEqual(summary_b.data['company']['id'], comp_b.id)
        self.assertEqual(summary_b.data['users']['total'], 1)
        self.assertEqual(summary_b.data['users']['active'], 1)
        self.assertEqual(summary_b.data['users']['inactive'], 0)
        self.assertEqual(len(summary_b.data['users']['by_role']), 7)
        self.assertEqual(summary_b.data['distributors'], {'total': 1, 'active': 1, 'pending': 0, 'suspended': 0, 'blocked': 0})
        self.assertEqual(summary_b.data['territories_total'], 1)
        self.assertEqual(summary_b.data['products'], {'total': 1, 'active': 1, 'inactive': 0})
        self.assertGreater(len(summary_b.data['recent_audit_logs']), 0)
        self.assertTrue(all(log['company_id'] == comp_b.id for log in summary_b.data['recent_audit_logs']))

    @override_settings(MAILERS={'default': {'BACKEND': 'django.core.mail.backends.locmem.EmailBackend'}})
    def test_step4_stateless_forgot_password_and_reset_confirm(self):
        mail.outbox.clear()
        reg = self._register_company(
            self.client_a, 'Reset Co', 'Reset Admin', 'reset.admin@example.com', '9820010301', 'InitialReset#1'
        )
        old_access = reg.data['access']
        self.client_a.credentials(HTTP_AUTHORIZATION=f'Bearer {old_access}')
        acc_role = Role.objects.get(name='Accountant')
        self.client_a.post(
            '/api/auth/users/',
            {'name': 'Inactive U', 'email': 'reset.inactive@example.com', 'phone': '9820010302', 'role_id': acc_role.id, 'password': 'InitialReset#1', 'status': 'inactive'},
            format='json',
        )

        # 1. Nonexistent & inactive emails return generic 200 without sending email or adding audit logs
        logs_before = AuditLog.objects.count()
        unknown_res = APIClient().post('/api/auth/forgot-password/', {'email': 'noone@example.com'}, format='json')
        inactive_res = APIClient().post('/api/auth/forgot-password/', {'email': 'reset.inactive@example.com'}, format='json')
        self.assertEqual(unknown_res.status_code, status.HTTP_200_OK)
        self.assertEqual(inactive_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(AuditLog.objects.count(), logs_before)

        # 2. Active user request sends email cleanly without exposing uid/token in API response
        req_res = APIClient().post('/api/auth/forgot-password/', {'email': 'reset.admin@example.com'}, format='json')
        self.assertEqual(req_res.status_code, status.HTTP_200_OK)
        self.assertEqual(req_res.data, unknown_res.data)
        self.assertNotIn('token', req_res.data)
        self.assertNotIn('uid', req_res.data)
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(AuditLog.objects.filter(company_id=reg.data['user']['company_id'], action='Password Reset Requested').exists())

        # Extract uid and token from outgoing email body
        body = mail.outbox[0].body
        reset_url_line = next(line for line in body.splitlines() if 'uid=' in line and 'token=' in line)
        params = parse_qs(urlparse(reset_url_line.strip()).query)
        uidb64 = params['uid'][0]
        token = params['token'][0]

        # 3. Invalid token / uid rejected (400)
        self.assertEqual(
            APIClient().post('/api/auth/reset-password-confirm/', {'uidb64': 'bad!', 'token': token, 'new_password': 'ResetDonePass#2'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            APIClient().post('/api/auth/reset-password-confirm/', {'uidb64': uidb64, 'token': 'bad-token', 'new_password': 'ResetDonePass#2'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # 4. Atomic rollback on confirm if audit fails (reset throttle window first)
        cache.clear()
        with patch('accounts.views.push_audit_log', side_effect=RuntimeError('Simulated DB failure')):
            with self.assertRaises(RuntimeError):
                APIClient().post('/api/auth/reset-password-confirm/', {'uidb64': uidb64, 'token': token, 'new_password': 'ResetDonePass#2'}, format='json')
        self.assertTrue(User.objects.get(email='reset.admin@example.com').check_password('InitialReset#1'))

        # 5. Valid reset succeeds, writes audit log without token/password, invalidates token reuse & old access token
        conf_res = APIClient().post(
            '/api/auth/reset-password-confirm/',
            {'uidb64': uidb64, 'token': token, 'new_password': 'ResetDonePass#2'},
            format='json',
        )
        self.assertEqual(conf_res.status_code, status.HTTP_200_OK)
        self.assertTrue(AuditLog.objects.filter(company_id=reg.data['user']['company_id'], action='Password Reset Completed').exists())
        all_details = ' '.join(AuditLog.objects.values_list('details', flat=True))
        for secret in (token, 'InitialReset#1', 'ResetDonePass#2', 'argon2$'):
            self.assertNotIn(secret, all_details)

        # Reusing same token fails cleanly (400)
        reuse_res = APIClient().post(
            '/api/auth/reset-password-confirm/',
            {'uidb64': uidb64, 'token': token, 'new_password': 'AnotherResetPass#3'},
            format='json',
        )
        self.assertEqual(reuse_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Old access token rejected, new password logs in cleanly
        self.assertEqual(self.client_a.get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)
        new_login = APIClient().post('/api/auth/login/', {'email': 'reset.admin@example.com', 'password': 'ResetDonePass#2'}, format='json')
        self.assertEqual(new_login.status_code, status.HTTP_200_OK)

    def test_step4_regression_auth_endpoints_inactive_company_and_guards(self):
        reg = self._register_company(
            self.client_a, 'Regress Co', 'Regress Admin', 'reg.admin@example.com', '9820010401', 'RegressPass#1'
        )
        access = reg.data['access']
        refresh = reg.data['refresh']
        sa_id = reg.data['user']['id']
        comp_id = reg.data['user']['company_id']
        roles = {r.name: r.id for r in Role.objects.all()}

        # /auth/me/, /auth/roles/, /auth/logout/ unauthenticated -> 401
        self.assertEqual(APIClient().get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(APIClient().get('/api/auth/roles/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(APIClient().post('/api/auth/logout/', {}, format='json').status_code, status.HTTP_401_UNAUTHORIZED)

        self.client_a.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        me_res = self.client_a.get('/api/auth/me/')
        self.assertEqual(me_res.status_code, status.HTTP_200_OK)
        self.assertEqual(me_res.data['email'], 'reg.admin@example.com')

        roles_res = self.client_a.get('/api/auth/roles/')
        self.assertEqual(roles_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(roles_res.data), 7)

        # Create Salesman to test /auth/roles/ 403 and Super Admin promotion guard
        sales_res = self.client_a.post(
            '/api/auth/users/',
            {'name': 'Reg Sales', 'email': 'reg.sales@example.com', 'phone': '9820010402', 'role_id': roles['Salesman'], 'password': 'RegressPass#1'},
            format='json',
        )
        sales_id = sales_res.data['id']
        sales_login = APIClient().post('/api/auth/login/', {'email': 'reg.sales@example.com', 'password': 'RegressPass#1'}, format='json')
        sales_client = APIClient()
        sales_client.credentials(HTTP_AUTHORIZATION=f"Bearer {sales_login.data['access']}")
        self.assertEqual(sales_client.get('/api/auth/roles/').status_code, status.HTTP_403_FORBIDDEN)

        # Self-deactivation, self-role-downgrade, and Super Admin promotion guards
        self.assertEqual(
            self.client_a.patch(f'/api/auth/users/{sa_id}/', {'status': 'inactive'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client_a.patch(f'/api/auth/users/{sa_id}/', {'role_id': roles['Company Manager']}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client_a.patch(f'/api/auth/users/{sales_id}/', {'role_id': roles['Super Admin']}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Active token refresh & logout audit
        ref_res = APIClient().post('/api/auth/refresh/', {'refresh': refresh}, format='json')
        self.assertEqual(ref_res.status_code, status.HTTP_200_OK)
        self.assertIn('access', ref_res.data)

        logout_res = self.client_a.post('/api/auth/logout/', {}, format='json')
        self.assertEqual(logout_res.status_code, status.HTTP_200_OK)
        self.assertTrue(AuditLog.objects.filter(company_id=comp_id, action='User Logout').exists())

        # Inactive company blocks login, refresh, and all JWT-protected endpoints
        Company.objects.filter(pk=comp_id).update(status=Company.Status.INACTIVE)
        self.assertEqual(
            APIClient().post('/api/auth/login/', {'email': 'reg.admin@example.com', 'password': 'RegressPass#1'}, format='json').status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.assertEqual(
            APIClient().post('/api/auth/refresh/', {'refresh': refresh}, format='json').status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.assertEqual(self.client_a.get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client_a.get('/api/auth/users/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client_a.post('/api/auth/logout/', {}, format='json').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client_a.get('/api/dms/bootstrap/').status_code, status.HTTP_401_UNAUTHORIZED)

    def test_security_self_password_patch_blocked_and_admin_reset_controls(self):
        reg_a = self._register_company(
            self.client_a, 'Sec Co A', 'Sec Admin', 'sec.admin@example.com', '9820010501', 'OldAdminPass#1'
        )
        reg_b = self._register_company(
            self.client_b, 'Sec Co B', 'Sec Admin B', 'sec.admin.b@example.com', '9820010502', 'OtherAdminPass#1'
        )
        self.assertEqual(reg_a.status_code, status.HTTP_201_CREATED)
        self.assertEqual(reg_b.status_code, status.HTTP_201_CREATED)

        sa_id = reg_a.data['user']['id']
        comp_a_id = reg_a.data['user']['company_id']
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_a.data['access']}")
        self.client_b.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_b.data['access']}")
        roles = {r.name: r.id for r in Role.objects.all()}

        # Unrelated self profile PATCH remains permitted
        ok_profile = self.client_a.patch(
            f'/api/auth/users/{sa_id}/',
            {'name': 'Sec Admin Renamed', 'status': 'active'},
            format='json',
        )
        self.assertEqual(ok_profile.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_profile.data['name'], 'Sec Admin Renamed')

        # A. Super Admin cannot change own password via PATCH (strong or weak)
        for candidate_pwd in ('SelfPatchNew#2', '123'):
            self_pwd_patch = self.client_a.patch(
                f'/api/auth/users/{sa_id}/',
                {'password': candidate_pwd},
                format='json',
            )
            self.assertEqual(self_pwd_patch.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn('password', self_pwd_patch.data)
            self.assertIn('POST /api/auth/change-password/', str(self_pwd_patch.data['password']))
        self.assertTrue(User.objects.get(pk=sa_id).check_password('OldAdminPass#1'))

        # B. Same Super Admin can change password via POST /api/auth/change-password/ with current_password
        chg_res = self.client_a.post(
            '/api/auth/change-password/',
            {'current_password': 'OldAdminPass#1', 'new_password': 'SelfChangeNew#2'},
            format='json',
        )
        self.assertEqual(chg_res.status_code, status.HTTP_200_OK)
        self.assertTrue(User.objects.get(pk=sa_id).check_password('SelfChangeNew#2'))

        sa_relogin = APIClient().post(
            '/api/auth/login/',
            {'email': 'sec.admin@example.com', 'password': 'SelfChangeNew#2'},
            format='json',
        )
        self.assertEqual(sa_relogin.status_code, status.HTTP_200_OK)
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {sa_relogin.data['access']}")

        # Create target operational user in Company A and log them in
        staff_create = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Target Staff',
                'email': 'sec.staff@example.com',
                'phone': '9820010503',
                'role_id': roles['Accountant'],
                'password': 'StaffInitial#1',
            },
            format='json',
        )
        self.assertEqual(staff_create.status_code, status.HTTP_201_CREATED)
        staff_id = staff_create.data['id']

        staff_login = APIClient().post(
            '/api/auth/login/',
            {'email': 'sec.staff@example.com', 'password': 'StaffInitial#1'},
            format='json',
        )
        self.assertEqual(staff_login.status_code, status.HTTP_200_OK)
        staff_old_client = APIClient()
        staff_old_client.credentials(HTTP_AUTHORIZATION=f"Bearer {staff_login.data['access']}")
        self.assertEqual(staff_old_client.get('/api/auth/me/').status_code, status.HTTP_200_OK)

        # Cross-company Super Admin & non-Super-Admin cannot reset target user's password
        self.assertEqual(
            self.client_b.patch(f'/api/auth/users/{staff_id}/', {'password': 'CrossCoReset#9'}, format='json').status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(
            staff_old_client.patch(f'/api/auth/users/{staff_id}/', {'password': 'SelfRoleReset#9'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # D. Invalid passwords rejected by Django validators (short, numeric, target-attribute similarity)
        for bad_pwd in ('123', '123456789', 'sec.staff@example.com'):
            bad_reset = self.client_a.patch(
                f'/api/auth/users/{staff_id}/',
                {'password': bad_pwd},
                format='json',
            )
            self.assertEqual(bad_reset.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn('password', bad_reset.data)
        self.assertTrue(User.objects.get(pk=staff_id).check_password('StaffInitial#1'))

        # C. Authorized Super Admin can reset another user's password cleanly without leaking secrets
        logs_before = AuditLog.objects.filter(company_id=comp_a_id).count()
        ok_reset = self.client_a.patch(
            f'/api/auth/users/{staff_id}/',
            {'password': 'StaffReset#99'},
            format='json',
        )
        self.assertEqual(ok_reset.status_code, status.HTTP_200_OK)
        self.assertNotIn('password', ok_reset.data)
        self.assertNotIn('password_hash', ok_reset.data)
        self.assertNotIn('StaffReset#99', str(ok_reset.data))

        staff_db = User.objects.get(pk=staff_id)
        self.assertTrue(staff_db.password.startswith('argon2$'))
        self.assertTrue(staff_db.check_password('StaffReset#99'))

        new_logs = AuditLog.objects.filter(company_id=comp_a_id).order_by('-id')[:5]
        self.assertGreater(AuditLog.objects.filter(company_id=comp_a_id).count(), logs_before)
        all_details = ' '.join(log.details or '' for log in new_logs)
        self.assertIn('password', all_details)
        for secret in ('StaffInitial#1', 'StaffReset#99', 'argon2$'):
            self.assertNotIn(secret, all_details)

        # E. CHECK_REVOKE_TOKEN invalidates target user's previously issued access token
        self.assertEqual(staff_old_client.get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(
            APIClient().post('/api/auth/login/', {'email': 'sec.staff@example.com', 'password': 'StaffInitial#1'}, format='json').status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.assertEqual(
            APIClient().post('/api/auth/login/', {'email': 'sec.staff@example.com', 'password': 'StaffReset#99'}, format='json').status_code,
            status.HTTP_200_OK,
        )

    def test_security_user_patch_audit_failure_rolls_back(self):
        reg = self._register_company(
            self.client_a, 'Patch Rollback Co', 'PR Admin', 'pr.admin@example.com', '9820010601', 'RollbackPass#1'
        )
        self.assertEqual(reg.status_code, status.HTTP_201_CREATED)
        self.client_a.credentials(HTTP_AUTHORIZATION=f"Bearer {reg.data['access']}")
        roles = {r.name: r.id for r in Role.objects.all()}

        created = self.client_a.post(
            '/api/auth/users/',
            {
                'name': 'Original Patch Name',
                'email': 'pr.target@example.com',
                'phone': '9820010602',
                'role_id': roles['Accountant'],
                'password': 'RollbackPass#1',
            },
            format='json',
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)
        target = User.objects.get(pk=created.data['id'])

        with patch('accounts.views.push_audit_log', side_effect=RuntimeError('Simulated audit failure')):
            with self.assertRaises(RuntimeError):
                self.client_a.patch(
                    f'/api/auth/users/{target.id}/',
                    {
                        'name': 'Mutated Should Rollback',
                        'phone': '9899999999',
                        'status': 'inactive',
                    },
                    format='json',
                )

        target.refresh_from_db()
        self.assertEqual(target.name, 'Original Patch Name')
        self.assertEqual(target.phone, '9820010602')
        self.assertEqual(target.status, User.Status.ACTIVE)
