import React, { useMemo, useState } from 'react';
import {
  Plus,
  Power,
  Eye,
  Monitor,
  ShieldCheck,
  Briefcase,
  Building2,
  UserRound,
  Store,
  Calculator,
  Truck,
  ArrowLeft,
  Pencil,
  EyeOff,
  Lock,
} from 'lucide-react';
import { useDms } from '../../context/DmsContext';
import { ROLE_LIST, ROLES_BY_ID } from '../../config/rbac';
import type { RoleName, User } from '../../types/schema';
import { formatMoney } from '../../services/api';
import { getPasswordValidationError } from '../../utils/passwordValidation';
import { PasswordChecklist, PasswordMatchIndicator } from '../../components/PasswordChecklist';
import { Button, Card, EmptyState, Field, inputCls, Modal, PageHeader, StatusBadge } from '../../components/ui';

const ROLE_ICONS: Record<RoleName, React.ElementType> = {
  super_admin: ShieldCheck,
  company_manager: Briefcase,
  distributor: Building2,
  salesman: UserRound,
  retailer: Store,
  accountant: Calculator,
  delivery_staff: Truck,
};

const NON_ADMIN_ROLES = ROLE_LIST.filter((r) => r.id !== 'super_admin');

function needsDistributorLink(role: RoleName | ''): boolean {
  return role === 'distributor' || role === 'salesman';
}

function needsRetailerLink(role: RoleName | ''): boolean {
  return role === 'retailer';
}

export const UsersPage: React.FC = () => {
  const {
    db,
    authUser,
    notify,
    userRoleFilter,
    setUserRoleFilter,
    addUser,
    updateUser,
    toggleUserStatus,
    updateUserRole,
    enterPreviewMode,
  } = useDms();

  const [open, setOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [profileUser, setProfileUser] = useState<User | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleId, setRoleId] = useState<RoleName | ''>('');
  const [linkedEntityId, setLinkedEntityId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [showAddConfirmPassword, setShowAddConfirmPassword] = useState(false);
  const [addPasswordTouched, setAddPasswordTouched] = useState(false);
  const [addSubmitAttempted, setAddSubmitAttempted] = useState(false);

  // Edit User modal state
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRoleId, setEditRoleId] = useState<RoleName | ''>('');
  const [editLinkedEntityId, setEditLinkedEntityId] = useState('');

  const filteredUsers = useMemo(
    () =>
      userRoleFilter === 'all'
        ? db.users
        : db.users.filter((u) => u.role_id === userRoleFilter),
    [db.users, userRoleFilter]
  );

  // Keep profile modal synchronized with live DB updates (status/role changes)
  const activeProfile = useMemo(
    () => (profileUser ? db.users.find((u) => u.id === profileUser.id) ?? null : null),
    [db.users, profileUser]
  );

  const getRoleEntitySummary = (u: User): string => {
    if (u.role_id === 'distributor') {
      const dist = db.distributors.find((d) => d.id === (u.linked_entity_id || 'DIST-1'));
      const ter = dist ? db.territories.find((t) => t.id === dist.territory_id) : undefined;
      return dist ? `${dist.name} (${dist.code})${ter ? ` · ${ter.name}` : ''}` : 'No linked distributor';
    }
    if (u.role_id === 'salesman') {
      const dist = db.distributors.find((d) => d.id === (u.linked_entity_id || 'DIST-1'));
      const beats = db.beats.filter((b) => b.salesman_id === u.id);
      return `${dist?.name ?? 'Distributor'} · ${beats.length} route(s)`;
    }
    if (u.role_id === 'retailer') {
      const ret = db.retailers.find((r) => r.id === (u.linked_entity_id || 'RET-1'));
      const beat = ret ? db.beats.find((b) => b.id === ret.beat_id) : undefined;
      return ret ? `${ret.name} (${ret.type})${beat ? ` · ${beat.name}` : ''}` : 'No linked shop';
    }
    if (u.role_id === 'delivery_staff') {
      const assigned = db.dispatches.filter((d) => d.driver_id === u.id);
      const openCount = assigned.filter((d) => d.status !== 'Delivered').length;
      return `${assigned.length} assigned deliveries (${openCount} open)`;
    }
    if (u.role_id === 'accountant') {
      const recorded = db.payments.filter((p) => p.recorded_by_user_id === u.id).length;
      return `${recorded} payment record(s) · ${db.invoices.length} invoices`;
    }
    return db.settings.company_name;
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setAddSubmitAttempted(true);
    const targetRole =
      roleId ||
      (userRoleFilter !== 'all' && userRoleFilter !== 'super_admin' ? userRoleFilter : '');
    if (!targetRole || targetRole === 'super_admin') {
      notify('Please select one of the six operational roles.', 'error');
      return;
    }
    if ((needsDistributorLink(targetRole) || needsRetailerLink(targetRole)) && !linkedEntityId) {
      notify(
        needsRetailerLink(targetRole)
          ? 'Please select a linked Retailer.'
          : 'Please select a linked Distributor.',
        'error'
      );
      return;
    }
    const pwdError = getPasswordValidationError(password);
    if (pwdError) {
      notify(pwdError, 'error');
      return;
    }
    if (password !== confirmPassword) {
      notify('Password and Confirm Password do not match.', 'error');
      return;
    }
    const ok = addUser({
      name,
      email,
      phone,
      role_id: targetRole,
      linked_entity_id:
        needsDistributorLink(targetRole) || needsRetailerLink(targetRole) ? linkedEntityId : null,
      status: 'Active',
      password,
    });
    if (ok) {
      setName('');
      setEmail('');
      setPhone('');
      setRoleId('');
      setLinkedEntityId('');
      setPassword('');
      setConfirmPassword('');
      setShowAddPassword(false);
      setShowAddConfirmPassword(false);
      setAddPasswordTouched(false);
      setAddSubmitAttempted(false);
      setOpen(false);
    }
  };

  const openEditModal = (u: User) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditPhone(u.phone);
    setEditRoleId(u.role_id);
    setEditLinkedEntityId(u.linked_entity_id ?? '');
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || !editRoleId) return;
    if ((needsDistributorLink(editRoleId) || needsRetailerLink(editRoleId)) && !editLinkedEntityId) {
      notify(
        needsRetailerLink(editRoleId)
          ? 'Please select a linked Retailer.'
          : 'Please select a linked Distributor.',
        'error'
      );
      return;
    }
    const ok = updateUser(editingUser.id, {
      name: editName,
      email: editEmail,
      phone: editPhone,
      role_id: editRoleId,
      linked_entity_id:
        needsDistributorLink(editRoleId) || needsRetailerLink(editRoleId)
          ? editLinkedEntityId
          : null,
    });
    if (ok) {
      setEditingUser(null);
    }
  };

  const activeRoleMeta = userRoleFilter !== 'all' ? ROLES_BY_ID[userRoleFilter] : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={activeRoleMeta ? `${activeRoleMeta.name} — Users` : 'User & Role Management'}
        subtitle={
          activeRoleMeta
            ? `Showing ${filteredUsers.length} account(s) assigned to ${activeRoleMeta.name}.`
            : 'Select a role card to filter users, inspect profiles, or preview dashboards.'
        }
        action={
          <div className="flex flex-wrap gap-2">
            {userRoleFilter !== 'all' && (
              <Button variant="outline" onClick={() => setUserRoleFilter('all')}>
                <ArrowLeft className="w-4 h-4" />
                All Roles
              </Button>
            )}
            <Button
              variant="success"
              onClick={() => {
                setRoleId(
                  userRoleFilter !== 'all' && userRoleFilter !== 'super_admin' ? userRoleFilter : ''
                );
                setLinkedEntityId('');
                setPassword('');
                setConfirmPassword('');
                setShowAddPassword(false);
                setShowAddConfirmPassword(false);
                setAddPasswordTouched(false);
                setAddSubmitAttempted(false);
                setOpen(true);
              }}
            >
              <Plus className="w-4 h-4" />
              Add New User
            </Button>
          </div>
        }
      />

      {/* 7 Role Filter Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {ROLE_LIST.map((role) => {
          const Icon = ROLE_ICONS[role.id];
          const count = db.users.filter((u) => u.role_id === role.id).length;
          const selected = userRoleFilter === role.id;
          return (
            <button
              key={role.id}
              type="button"
              onClick={() => setUserRoleFilter(selected ? 'all' : role.id)}
              className={`text-left rounded-xl border-2 p-2.5 transition flex flex-col justify-between gap-1.5 ${
                selected
                  ? 'border-emerald-700 bg-emerald-50 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-emerald-500'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${role.iconBg}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-sm font-extrabold text-slate-900 tabular-nums">{count}</span>
              </div>
              <p className="text-xs font-bold text-slate-900 leading-tight truncate">{role.name}</p>
            </button>
          );
        })}
      </div>

      {/* Filtered User List */}
      {filteredUsers.length === 0 ? (
        <EmptyState message="No users found under this role." />
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden space-y-2.5">
            <h2 className="text-base font-bold px-1">
              {activeRoleMeta ? `${activeRoleMeta.name} Accounts` : 'All Registered Users'} ({filteredUsers.length})
            </h2>
            {filteredUsers.map((u) => {
              const isCurrentAccount = Boolean(authUser?.id && u.id === authUser.id);
              return (
                <Card key={u.id} className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-bold text-slate-900">{u.name}</p>
                        {isCurrentAccount && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            Current Account
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-emerald-800">{ROLES_BY_ID[u.role_id].name}</p>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {u.phone ? `${u.email} · ${u.phone}` : u.email}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{getRoleEntitySummary(u)}</p>
                    </div>
                    <StatusBadge status={u.status} />
                  </div>

                  <Field label="Assigned Role">
                    <select
                      value={u.role_id}
                      disabled={isCurrentAccount || u.role_id === 'super_admin'}
                      onChange={(e) => updateUserRole(u.id, e.target.value as RoleName)}
                      className={inputCls}
                      aria-label={`Role for ${u.name}`}
                    >
                      {(u.role_id === 'super_admin' ? ROLE_LIST : NON_ADMIN_ROLES).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <div className="flex flex-wrap gap-2">
                    {!isCurrentAccount && (
                      <>
                        <Button variant="outline" onClick={() => setProfileUser(u)} className="flex-1 min-w-[120px]">
                          <Eye className="w-4 h-4" />
                          View Profile
                        </Button>
                        <Button variant="outline" onClick={() => openEditModal(u)}>
                          <Pencil className="w-4 h-4" />
                          Edit
                        </Button>
                      </>
                    )}
                    <Button variant="outline" onClick={() => toggleUserStatus(u.id)} className="flex-1 min-w-[120px]">
                      <Power className="w-4 h-4" />
                      {u.status === 'Active' ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Desktop Table */}
          <Card className="hidden md:block overflow-x-auto">
            <h2 className="text-base sm:text-lg font-bold mb-3">
              {activeRoleMeta ? `${activeRoleMeta.name} Accounts` : 'All Registered Users'} ({filteredUsers.length})
            </h2>
            <table className="w-full text-left border-collapse text-sm min-w-[760px]">
              <thead>
                <tr className="border-b-2 border-slate-300 text-slate-700">
                  <th className="py-2 pr-3">Name &amp; Linked Info</th>
                  <th className="py-2 px-3">Assigned Role</th>
                  <th className="py-2 px-3">Email / Contact</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const isCurrentAccount = Boolean(authUser?.id && u.id === authUser.id);
                  return (
                    <tr key={u.id} className="border-b border-slate-200">
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{u.name}</span>
                          {isCurrentAccount && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              Current Account
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{getRoleEntitySummary(u)}</div>
                      </td>
                      <td className="py-2 px-3">
                        <select
                          value={u.role_id}
                          disabled={isCurrentAccount || u.role_id === 'super_admin'}
                          onChange={(e) => updateUserRole(u.id, e.target.value as RoleName)}
                          className="min-h-[36px] px-2.5 py-1 text-sm bg-white border-2 border-slate-300 rounded-lg text-slate-900 disabled:bg-slate-100 disabled:text-slate-600"
                          aria-label={`Role for ${u.name}`}
                        >
                          {(u.role_id === 'super_admin' ? ROLE_LIST : NON_ADMIN_ROLES).map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3 text-slate-700">
                        <div>{u.email}</div>
                        <div className="text-xs text-slate-500">{u.phone || 'Not provided'}</div>
                      </td>
                      <td className="py-2 px-3">
                        <StatusBadge status={u.status} />
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {!isCurrentAccount && (
                            <>
                              <Button variant="outline" onClick={() => setProfileUser(u)}>
                                <Eye className="w-4 h-4" />
                                View Profile
                              </Button>
                              <Button variant="outline" onClick={() => openEditModal(u)}>
                                <Pencil className="w-4 h-4" />
                                Edit
                              </Button>
                            </>
                          )}
                          <Button variant="outline" onClick={() => toggleUserStatus(u.id)}>
                            <Power className="w-4 h-4" />
                            {u.status === 'Active' ? 'Turn Off' : 'Turn On'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {/* User Profile Details Modal (No Passwords Displayed) */}
      <Modal
        open={Boolean(activeProfile)}
        title={activeProfile ? `User Profile — ${activeProfile.name}` : 'User Profile'}
        onClose={() => setProfileUser(null)}
        maxWidthClass="sm:max-w-2xl"
      >
        {activeProfile && (() => {
          const roleMeta = ROLES_BY_ID[activeProfile.role_id];
          const linkedDist =
            activeProfile.role_id === 'distributor' || activeProfile.role_id === 'salesman'
              ? db.distributors.find((d) => d.id === (activeProfile.linked_entity_id || 'DIST-1'))
              : undefined;
          const distTerritory = linkedDist
            ? db.territories.find((t) => t.id === linkedDist.territory_id)
            : undefined;
          const distWarehouses = linkedDist
            ? db.warehouses.filter((w) => w.distributor_id === linkedDist.id)
            : [];
          const salesmanBeats =
            activeProfile.role_id === 'salesman'
              ? db.beats.filter((b) => b.salesman_id === activeProfile.id)
              : [];
          const linkedRetailer =
            activeProfile.role_id === 'retailer'
              ? db.retailers.find((r) => r.id === (activeProfile.linked_entity_id || 'RET-1'))
              : undefined;
          const retailerBeat = linkedRetailer
            ? db.beats.find((b) => b.id === linkedRetailer.beat_id)
            : undefined;
          const retailerDist = linkedRetailer
            ? db.distributors.find((d) => d.id === linkedRetailer.distributor_id)
            : undefined;
          const driverDispatches =
            activeProfile.role_id === 'delivery_staff'
              ? db.dispatches.filter((d) => d.driver_id === activeProfile.id)
              : [];
          const accountantPayments =
            activeProfile.role_id === 'accountant'
              ? db.payments.filter((p) => p.recorded_by_user_id === activeProfile.id)
              : [];

          return (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">{activeProfile.name}</h3>
                  <p className="text-xs font-mono text-slate-500">User ID: {activeProfile.id}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${roleMeta.iconBg}`}>
                    {roleMeta.name}
                  </span>
                  <StatusBadge status={activeProfile.status} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-500">Email Address</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{activeProfile.email}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-500">Contact Number</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{activeProfile.phone || 'Not provided'}</p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <p className="text-xs font-semibold text-slate-500">Role Scope</p>
                <p className="text-sm font-semibold text-slate-900">{roleMeta.description}</p>
              </div>

              {/* Linked Business Entities (Schema-aligned) */}
              {linkedDist && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-1 text-sm">
                  <p className="text-xs font-bold text-emerald-900 uppercase">Linked Distributor</p>
                  <p className="font-bold text-slate-900">
                    {linkedDist.name} ({linkedDist.code})
                  </p>
                  <p className="text-xs text-slate-700">
                    Territory: {distTerritory ? `${distTerritory.name} (${distTerritory.region})` : linkedDist.territory_id} · GST: {linkedDist.gst_no}
                  </p>
                  <p className="text-xs text-slate-700">
                    Address: {linkedDist.address} · Credit Limit: {formatMoney(linkedDist.credit_limit)} · Status: {linkedDist.status}
                  </p>
                  {distWarehouses.length > 0 && (
                    <p className="text-xs text-slate-600">
                      Warehouses: {distWarehouses.map((w) => `${w.name} (${w.location})`).join(', ')}
                    </p>
                  )}
                </div>
              )}

              {activeProfile.role_id === 'salesman' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1 text-sm">
                  <p className="text-xs font-bold text-slate-700 uppercase">Assigned Beats / Routes</p>
                  {salesmanBeats.length === 0 ? (
                    <p className="text-xs text-slate-500">No beats assigned.</p>
                  ) : (
                    <ul className="text-xs text-slate-700 space-y-0.5">
                      {salesmanBeats.map((b) => (
                        <li key={b.id}>
                          • <strong>{b.name}</strong> ({b.route})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {linkedRetailer && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-1 text-sm">
                  <p className="text-xs font-bold text-emerald-900 uppercase">Linked Retailer / Shop</p>
                  <p className="font-bold text-slate-900">
                    {linkedRetailer.name} ({linkedRetailer.type})
                  </p>
                  <p className="text-xs text-slate-700">
                    Address: {linkedRetailer.address} · GST: {linkedRetailer.gst_no} · Credit Limit: {formatMoney(linkedRetailer.credit_limit)}
                  </p>
                  <p className="text-xs text-slate-700">
                    Distributor: {retailerDist?.name ?? linkedRetailer.distributor_id} · Beat: {retailerBeat?.name ?? linkedRetailer.beat_id}
                  </p>
                </div>
              )}

              {activeProfile.role_id === 'delivery_staff' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <strong>Delivery Assignments:</strong> {driverDispatches.length} total (
                  {driverDispatches.filter((d) => d.status === 'Delivered').length} delivered,{' '}
                  {driverDispatches.filter((d) => d.status !== 'Delivered').length} open)
                </div>
              )}

              {activeProfile.role_id === 'accountant' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <strong>Financial Records:</strong> {accountantPayments.length} payment(s) recorded by this user ·{' '}
                  {db.invoices.length} invoices · {db.credit_notes.length} credit notes
                </div>
              )}

              {(activeProfile.role_id === 'super_admin' || activeProfile.role_id === 'company_manager') && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <strong>Company:</strong> {db.settings.company_name}
                </div>
              )}

              {/* Controlled Read-Only Preview Mode + Account Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={activeProfile.id === authUser?.id}
                    onClick={() => toggleUserStatus(activeProfile.id)}
                  >
                    <Power className="w-4 h-4" />
                    {activeProfile.status === 'Active' ? 'Deactivate Account' : 'Activate Account'}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => setProfileUser(null)}>
                    Close
                  </Button>
                  {activeProfile.id !== authUser?.id && (
                    <Button
                      type="button"
                      variant="success"
                      onClick={() => {
                        const targetId = activeProfile.id;
                        setProfileUser(null);
                        enterPreviewMode(targetId);
                      }}
                    >
                      <Monitor className="w-4 h-4" />
                      View Dashboard
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={open}
        title="Add New User"
        onClose={() => {
          setPassword('');
          setConfirmPassword('');
          setShowAddPassword(false);
          setShowAddConfirmPassword(false);
          setAddPasswordTouched(false);
          setAddSubmitAttempted(false);
          setOpen(false);
        }}
      >
        <form onSubmit={handleAdd} noValidate className="space-y-4">
          <Field label="Full Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Suresh Verma" />
          </Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Email *">
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="user@gmail.com" />
            </Field>
            <Field label="Contact Number *">
              <input
                required
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputCls}
                placeholder="e.g. 9820000001"
              />
            </Field>
          </div>
          <Field label="Role">
            <select
              required
              value={roleId}
              onChange={(e) => {
                const nextRole = e.target.value as RoleName | '';
                setRoleId(nextRole);
                setLinkedEntityId('');
              }}
              className={inputCls}
            >
              <option value="">Select Role</option>
              {NON_ADMIN_ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          {needsDistributorLink(roleId) && (
            <Field label="Linked Distributor">
              <select
                required
                value={linkedEntityId}
                onChange={(e) => setLinkedEntityId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Distributor</option>
                {db.distributors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </Field>
          )}
          {needsRetailerLink(roleId) && (
            <Field label="Linked Retailer / Shop">
              <select
                required
                value={linkedEntityId}
                onChange={(e) => setLinkedEntityId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Retailer</option>
                {db.retailers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.type})
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div>
            <Field label="Password *">
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  required
                  type={showAddPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setAddPasswordTouched(true);
                    setPassword(e.target.value);
                  }}
                  className={`${inputCls} pl-9 pr-10`}
                  placeholder="Enter initial password"
                />
                <button
                  type="button"
                  onClick={() => setShowAddPassword((v) => !v)}
                  aria-label={showAddPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50"
                >
                  {showAddPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>
            <PasswordChecklist
              password={password}
              showValidation={addPasswordTouched || addSubmitAttempted}
            />
          </div>
          <div>
            <Field label="Confirm Password *">
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  required
                  type={showAddConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={`${inputCls} pl-9 pr-10`}
                  placeholder="Re-enter initial password"
                />
                <button
                  type="button"
                  onClick={() => setShowAddConfirmPassword((v) => !v)}
                  aria-label={showAddConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50"
                >
                  {showAddConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>
            <PasswordMatchIndicator
              password={password}
              confirmPassword={confirmPassword}
              showEmptyError={addSubmitAttempted}
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPassword('');
                setConfirmPassword('');
                setShowAddPassword(false);
                setShowAddConfirmPassword(false);
                setAddPasswordTouched(false);
                setAddSubmitAttempted(false);
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save User
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit User Details Modal (No Passwords Shown) */}
      <Modal open={Boolean(editingUser)} title="Edit User Details" onClose={() => setEditingUser(null)}>
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <Field label="Full Name">
            <input required value={editName} onChange={(e) => setEditName(e.target.value)} className={inputCls} />
          </Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Email *">
              <input required type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className={inputCls} />
            </Field>
            <Field label={editingUser?.phone ? 'Contact Number *' : 'Contact Number'}>
              <input
                required={Boolean(editingUser?.phone)}
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className={inputCls}
                placeholder="e.g. 9820000001"
              />
            </Field>
          </div>
          <Field label="Role">
            <select
              required
              disabled={editingUser?.role_id === 'super_admin'}
              value={editRoleId}
              onChange={(e) => {
                const nextRole = e.target.value as RoleName | '';
                setEditRoleId(nextRole);
                setEditLinkedEntityId('');
              }}
              className={inputCls}
            >
              {(editingUser?.role_id === 'super_admin' ? ROLE_LIST : NON_ADMIN_ROLES).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          {needsDistributorLink(editRoleId) && (
            <Field label="Linked Distributor">
              <select
                required
                value={editLinkedEntityId}
                onChange={(e) => setEditLinkedEntityId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Distributor</option>
                {db.distributors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </Field>
          )}
          {needsRetailerLink(editRoleId) && (
            <Field label="Linked Retailer / Shop">
              <select
                required
                value={editLinkedEntityId}
                onChange={(e) => setEditLinkedEntityId(e.target.value)}
                className={inputCls}
              >
                <option value="">Select Retailer</option>
                {db.retailers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.type})
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="success">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
