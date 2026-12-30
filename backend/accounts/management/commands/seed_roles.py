from django.core.management.base import BaseCommand
from django.db import transaction

from accounts.models import PREDEFINED_ROLES, ROLE_PERMISSIONS_MAP, Role


class Command(BaseCommand):
    help = 'Idempotently create the 7 predefined DMS Role records without modifying existing roles.'

    def handle(self, *args, **options):
        created_count = 0
        existing_count = 0

        with transaction.atomic():
            for role_name in PREDEFINED_ROLES:
                permissions = dict(ROLE_PERMISSIONS_MAP[role_name])
                _, created = Role.objects.get_or_create(
                    name=role_name,
                    defaults={'permissions': permissions},
                )
                if created:
                    created_count += 1
                    self.stdout.write(self.style.SUCCESS(f'Created role: {role_name}'))
                else:
                    existing_count += 1
                    self.stdout.write(f'Skipped existing role (preserved): {role_name}')

        self.stdout.write(
            self.style.SUCCESS(
                f'Role seeding finished: {created_count} created, {existing_count} already existed.'
            )
        )
