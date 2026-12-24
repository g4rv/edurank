'use client';

import { CreateDialog } from '@/components/ui/create-dialog';
import { DivisionForm } from './division-form';
import { createDivision } from '@/app/(dashboard)/divisions/actions';

/**
 * «Додати відділ» — the create form, in a dialog over the list.
 *
 * Same move as `CreateStaffDialog` for `/staff/new` (owner, 2026-09-21):
 * `/divisions/new` is deleted rather than kept as a second way in. Unlike
 * staff, `DivisionForm` stays a component of its own, but this dialog is now its
 * only caller: editing a відділ moved to the settings page
 * (`/divisions/[id]`, owner 2026-10-12).
 *
 * No props: the list page is ADMIN-only already, matching who may create a
 * відділ, and the form needs no dropdown data of its own.
 */
export function CreateDivisionDialog() {
  return (
    <CreateDialog
      trigger="Додати відділ"
      title="Новий відділ"
      description="Заповніть дані нового відділу"
    >
      {(dialog) => <DivisionForm action={createDivision} submitLabel="Створити" flat {...dialog} />}
    </CreateDialog>
  );
}
