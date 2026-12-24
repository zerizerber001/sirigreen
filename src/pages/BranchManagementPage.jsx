import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Store,
  Users,
  Plus,
  Edit3,
  Power,
  X,
  Loader2,
  ShieldCheck,
  UserCheck,
  Package,
  CheckSquare,
  Square,
  Search,
} from 'lucide-react';
import { api } from '../services/api';
import Pagination from '../components/Pagination';

export default function BranchManagementPage({
  currentUser,
  onBranchesChanged,
  registerModalClose,
  showToast,
}) {
  const [activeTab, setActiveTab] = useState('branches'); // 'branches' | 'users'
  const [branches, setBranches] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // Pagination
  const [branchPage, setBranchPage] = useState(1);
  const [branchPageSize, setBranchPageSize] = useState(10);
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);

  // Modal สาขา
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [savingBranch, setSavingBranch] = useState(false);
  const [togglingBranchId, setTogglingBranchId] = useState(null);
  const [branchForm, setBranchForm] = useState({
    branch_id: '',
    name: '',
    note: '',
    status: 'active',
  });

  // Modal ผู้ใช้งานและผูกสาขา
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [userForm, setUserForm] = useState({
    is_new: true,
    username: '',
    password: '',
    name: '',
    role: 'sale',
    status: 'active',
    branch_ids: [],
  });

  useEffect(() => {
    if (!registerModalClose) return;
    if (branchModalOpen) {
      registerModalClose(() => setBranchModalOpen(false));
    } else if (userModalOpen) {
      registerModalClose(() => setUserModalOpen(false));
    } else {
      registerModalClose(null);
    }
    return () => registerModalClose(null);
  }, [branchModalOpen, userModalOpen, registerModalClose]);

  const applyManagementData = useCallback(
    (data) => {
      if (!data) return;
      const bList = Array.isArray(data.branches) ? data.branches : [];
      const uList = Array.isArray(data.users) ? data.users : [];
      setBranches(bList);
      setUsers(uList);

      const activeBList = bList.filter((b) => b.status === 'active');
      onBranchesChanged?.(activeBList);
    },
    [onBranchesChanged]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getBranchManagement();
      if (res && res.success) {
        applyManagementData(res);
      } else {
        showToast(res?.message || 'ไม่สามารถดึงข้อมูลสาขาและผู้ใช้ได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [applyManagementData, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setBranchPage(1);
    setUserPage(1);
  }, [searchTerm, activeTab]);

  const branchNameMap = useMemo(() => {
    const map = {};
    branches.forEach((b) => {
      map[b.branch_id] = b;
    });
    return map;
  }, [branches]);

  const filteredBranches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.branch_id.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        (b.note || '').toLowerCase().includes(q)
    );
  }, [branches, searchTerm]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, searchTerm]);

  const pagedBranches = useMemo(() => {
    const start = (branchPage - 1) * branchPageSize;
    return filteredBranches.slice(start, start + branchPageSize);
  }, [filteredBranches, branchPage, branchPageSize]);

  const pagedUsers = useMemo(() => {
    const start = (userPage - 1) * userPageSize;
    return filteredUsers.slice(start, start + userPageSize);
  }, [filteredUsers, userPage, userPageSize]);

  /* ---------------- สาขา (Branches) ---------------- */

  const openAddBranch = () => {
    setBranchForm({
      branch_id: '',
      name: '',
      note: '',
      status: 'active',
    });
    setBranchModalOpen(true);
  };

  const openEditBranch = (br) => {
    setBranchForm({
      branch_id: br.branch_id,
      name: br.name,
      note: br.note || '',
      status: br.status || 'active',
    });
    setBranchModalOpen(true);
  };

  const handleSaveBranch = async (e) => {
    e.preventDefault();
    if (!branchForm.name.trim()) {
      showToast('กรุณากรอกชื่อสาขา', 'error');
      return;
    }

    setSavingBranch(true);
    try {
      const res = await api.saveBranch({
        branch_id: branchForm.branch_id,
        name: branchForm.name.trim(),
        note: branchForm.note.trim(),
        status: branchForm.status,
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกข้อมูลสาขาเรียบร้อยแล้ว');
        setBranchModalOpen(false);
        if (res.managementData) applyManagementData(res.managementData);
        else await loadData();
      } else {
        showToast(res?.message || 'ไม่สามารถบันทึกสาขาได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSavingBranch(false);
    }
  };

  const handleToggleBranchStatus = async (br) => {
    const nextStatus = br.status === 'active' ? 'inactive' : 'active';
    setTogglingBranchId(br.branch_id);
    try {
      const res = await api.saveBranch({
        branch_id: br.branch_id,
        name: br.name,
        note: br.note,
        status: nextStatus,
      });
      if (res && res.success) {
        showToast(res.message || 'เปลี่ยนสถานะสาขาเรียบร้อยแล้ว');
        if (res.managementData) applyManagementData(res.managementData);
        else await loadData();
      } else {
        showToast(res?.message || 'ไม่สามารถเปลี่ยนสถานะสาขาได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setTogglingBranchId(null);
    }
  };

  /* ---------------- ผู้ใช้งานและผูกสาขา (Users) ---------------- */

  const openAddUser = () => {
    const firstActiveBranch = branches.find((b) => b.status === 'active');
    setUserForm({
      is_new: true,
      username: '',
      password: '',
      name: '',
      role: 'sale',
      status: 'active',
      branch_ids: firstActiveBranch ? [firstActiveBranch.branch_id] : [],
    });
    setUserModalOpen(true);
  };

  const openEditUser = (u) => {
    setUserForm({
      is_new: false,
      username: u.username,
      password: '',
      name: u.name,
      role: u.role,
      status: u.status,
      branch_ids: Array.isArray(u.branch_ids) ? [...u.branch_ids] : [],
    });
    setUserModalOpen(true);
  };

  const toggleUserBranchCheckbox = (branchId) => {
    setUserForm((prev) => {
      const exists = prev.branch_ids.includes(branchId);
      const next = exists
        ? prev.branch_ids.filter((id) => id !== branchId)
        : [...prev.branch_ids, branchId];
      return { ...prev, branch_ids: next };
    });
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (!userForm.username.trim() || !userForm.name.trim()) {
      showToast('กรุณากรอก Username และชื่อผู้ใช้งานให้ครบถ้วน', 'error');
      return;
    }
    if (userForm.is_new && userForm.password.length < 4) {
      showToast('กรุณาตั้งรหัสผ่านอย่างน้อย 4 ตัวอักษร', 'error');
      return;
    }
    if (userForm.role !== 'admin' && userForm.branch_ids.length === 0) {
      showToast('กรุณาติ๊กเลือกสาขาให้ผู้ใช้อย่างน้อย 1 สาขา', 'error');
      return;
    }

    setSavingUser(true);
    try {
      const res = await api.saveUserAccount({
        is_new: userForm.is_new,
        username: userForm.username.trim(),
        password: userForm.password,
        name: userForm.name.trim(),
        role: userForm.role,
        status: userForm.status,
        branch_ids: userForm.role === 'admin' ? [] : userForm.branch_ids,
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกข้อมูลผู้ใช้งานเรียบร้อยแล้ว');
        setUserModalOpen(false);
        if (res.managementData) applyManagementData(res.managementData);
        else await loadData();
      } else {
        showToast(res?.message || 'ไม่สามารถบันทึกผู้ใช้งานได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSavingUser(false);
    }
  };

  const renderRoleBadge = (role) => {
    if (role === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
          <ShieldCheck className="w-3 h-3" />
          admin
        </span>
      );
    }
    if (role === 'pack') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900">
          <Package className="w-3 h-3" />
          pack
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">
        <UserCheck className="w-3 h-3" />
        sale
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* แถบสลับแท็บ: จัดการสาขา | ผูกสาขาให้ผู้ใช้ */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-xl bg-slate-100 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('branches')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
              activeTab === 'branches'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>จัดการสาขา ({branches.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
              activeTab === 'users'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>ผูกสาขาและผู้ใช้งาน ({users.length})</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                activeTab === 'branches'
                  ? 'ค้นหารหัส หรือชื่อสาขา...'
                  : 'ค้นหาชื่อผู้ใช้ หรือตำแหน่ง...'
              }
              className="w-full sm:w-64 pl-10 pr-4 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {activeTab === 'branches' ? (
            <button
              type="button"
              onClick={openAddBranch}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มสาขาใหม่</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openAddUser}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มผู้ใช้งานใหม่</span>
            </button>
          )}
        </div>
      </div>

      {/* แท็บที่ 1: ตารางสาขา */}
      {activeTab === 'branches' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">รหัสสาขา</th>
                  <th className="px-5 py-3.5 font-semibold">ชื่อสาขา</th>
                  <th className="px-5 py-3.5 font-semibold">รายละเอียด / ที่อยู่</th>
                  <th className="px-5 py-3.5 font-semibold text-center">
                    พนักงานที่ผูกไว้
                  </th>
                  <th className="px-5 py-3.5 font-semibold text-center">สถานะ</th>
                  <th className="px-5 py-3.5 font-semibold text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                      กำลังโหลดข้อมูลสาขา...
                    </td>
                  </tr>
                ) : pagedBranches.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                      ไม่พบข้อมูลสาขา
                    </td>
                  </tr>
                ) : (
                  pagedBranches.map((br) => {
                    const isActive = br.status === 'active';
                    const boundCount = users.filter(
                      (u) =>
                        u.role === 'admin' ||
                        (Array.isArray(u.branch_ids) &&
                          u.branch_ids.includes(br.branch_id))
                    ).length;

                    return (
                      <tr key={br.branch_id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3.5 font-mono text-xs font-bold text-emerald-800 whitespace-nowrap">
                          {br.branch_id}
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-slate-800">
                          {br.name}
                        </td>
                        <td className="px-5 py-3.5 text-slate-600">
                          {br.note || '-'}
                        </td>
                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                            {boundCount} คน
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              isActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {isActive ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditBranch(br)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-xs font-medium transition"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>แก้ไข</span>
                            </button>

                            <button
                              type="button"
                              disabled={togglingBranchId === br.branch_id}
                              onClick={() => handleToggleBranchStatus(br)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-50 ${
                                isActive
                                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              {togglingBranchId === br.branch_id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Power className="w-3.5 h-3.5" />
                              )}
                              <span>{isActive ? 'ปิดสาขา' : 'เปิดสาขา'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={branchPage}
            totalPages={Math.max(
              1,
              Math.ceil(filteredBranches.length / branchPageSize)
            )}
            totalItems={filteredBranches.length}
            pageSize={branchPageSize}
            onPageChange={setBranchPage}
            onPageSizeChange={(s) => {
              setBranchPageSize(s);
              setBranchPage(1);
            }}
          />
        </div>
      )}

      {/* แท็บที่ 2: ตารางผู้ใช้งานและการผูกสาขา */}
      {activeTab === 'users' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Username</th>
                  <th className="px-5 py-3.5 font-semibold">ชื่อผู้ใช้งาน</th>
                  <th className="px-5 py-3.5 font-semibold text-center">
                    ตำแหน่ง
                  </th>
                  <th className="px-5 py-3.5 font-semibold">
                    สาขาที่อนุญาตให้เข้าทำงาน
                  </th>
                  <th className="px-5 py-3.5 font-semibold text-center">สถานะ</th>
                  <th className="px-5 py-3.5 font-semibold text-right">
                    ผูกสาขา / แก้ไข
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                      กำลังโหลดรายชื่อผู้ใช้งาน...
                    </td>
                  </tr>
                ) : pagedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                      ไม่พบข้อมูลผู้ใช้งาน
                    </td>
                  </tr>
                ) : (
                  pagedUsers.map((u) => {
                    const isActive = u.status === 'active';
                    return (
                      <tr key={u.username} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {u.username}
                        </td>
                        <td className="px-5 py-3.5 font-medium text-slate-800 whitespace-nowrap">
                          {u.name}
                        </td>
                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          {renderRoleBadge(u.role)}
                        </td>
                        <td className="px-5 py-3.5">
                          {u.role === 'admin' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              เข้าได้ทุกสาขาอัตโนมัติ (Admin)
                            </span>
                          ) : u.branch_ids && u.branch_ids.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {u.branch_ids.map((bid) => {
                                const bObj = branchNameMap[bid];
                                return (
                                  <span
                                    key={bid}
                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                      bObj && bObj.status === 'active'
                                        ? 'bg-slate-100 text-slate-800 border-slate-200'
                                        : 'bg-red-50 text-red-600 border-red-200'
                                    }`}
                                  >
                                    {bObj ? `${bObj.name} (${bid})` : bid}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                              ยังไม่ได้ผูกสาขา
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              isActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {isActive ? 'active' : 'inactive'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ผูกสาขา / แก้ไข</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={userPage}
            totalPages={Math.max(
              1,
              Math.ceil(filteredUsers.length / userPageSize)
            )}
            totalItems={filteredUsers.length}
            pageSize={userPageSize}
            onPageChange={setUserPage}
            onPageSizeChange={(s) => {
              setUserPageSize(s);
              setUserPage(1);
            }}
          />
        </div>
      )}

      {/* Modal เพิ่ม / แก้ไขสาขา */}
      {branchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-base">
                {branchForm.branch_id
                  ? `แก้ไขข้อมูลสาขา (${branchForm.branch_id})`
                  : 'เพิ่มสาขาใหม่'}
              </h3>
              <button
                type="button"
                onClick={() => !savingBranch && setBranchModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBranch} className="p-6 space-y-4">
              {!branchForm.branch_id && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                  ระบบจะสร้างรหัสสาขาอัตโนมัติ (เช่น BR02, BR03) เมื่อกดบันทึก
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  ชื่อสาขา <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={branchForm.name}
                  onChange={(e) =>
                    setBranchForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="เช่น สาขาหน้าโรงพยาบาล, สาขาตลาดกลาง"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  รายละเอียด / ที่อยู่ (ถ้ามี)
                </label>
                <input
                  type="text"
                  value={branchForm.note}
                  onChange={(e) =>
                    setBranchForm((prev) => ({ ...prev, note: e.target.value }))
                  }
                  placeholder="เช่น อาคาร A ชั้น 1"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  สถานะสาขา
                </label>
                <select
                  value={branchForm.status}
                  onChange={(e) =>
                    setBranchForm((prev) => ({
                      ...prev,
                      status: e.target.value,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="active">เปิดใช้งาน (active)</option>
                  <option value="inactive">ปิดใช้งานชั่วคราว (inactive)</option>
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingBranch}
                  onClick={() => setBranchModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingBranch}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm disabled:opacity-60"
                >
                  {savingBranch && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>บันทึกสาขา</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal เพิ่ม / แก้ไขผู้ใช้ และติ๊กผูกหลายสาขา */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-slate-800 text-base">
                {userForm.is_new
                  ? 'เพิ่มผู้ใช้งานใหม่และผูกสาขา'
                  : `ตั้งค่าผู้ใช้และผูกสาขา (${userForm.username})`}
              </h3>
              <button
                type="button"
                onClick={() => !savingUser && setUserModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveUser}
              className="p-6 space-y-4 overflow-y-auto"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Username <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!userForm.is_new}
                    value={userForm.username}
                    onChange={(e) =>
                      setUserForm((prev) => ({
                        ...prev,
                        username: e.target.value,
                      }))
                    }
                    placeholder="เช่น sale02"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    {userForm.is_new ? (
                      <>
                        รหัสผ่าน <span className="text-red-500">*</span>
                      </>
                    ) : (
                      'เปลี่ยนรหัสผ่านใหม่ (ถ้าต้องการ)'
                    )}
                  </label>
                  <input
                    type="password"
                    required={userForm.is_new}
                    value={userForm.password}
                    onChange={(e) =>
                      setUserForm((prev) => ({
                        ...prev,
                        password: e.target.value,
                      }))
                    }
                    placeholder={
                      userForm.is_new
                        ? 'อย่างน้อย 4 ตัวอักษร'
                        : 'เว้นว่างไว้หากใช้รหัสเดิม'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  ชื่อ - นามสกุล (แสดงบนมุมขวาบนและใบเสร็จ){' '}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={userForm.name}
                  onChange={(e) =>
                    setUserForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="เช่น คุณสมหญิง (ขายหน้าร้าน)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    ตำแหน่ง (Role)
                  </label>
                  <select
                    value={userForm.role}
                    disabled={
                      !userForm.is_new &&
                      userForm.username.toLowerCase() ===
                        String(currentUser?.username || '').toLowerCase()
                    }
                    onChange={(e) =>
                      setUserForm((prev) => ({ ...prev, role: e.target.value }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100"
                  >
                    <option value="sale">sale (ขาย / ตรวจรับสต็อค)</option>
                    <option value="pack">pack (จัดการสินค้า / รับเข้า)</option>
                    <option value="admin">admin (ผู้ดูแลระบบ)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    สถานะบัญชี
                  </label>
                  <select
                    value={userForm.status}
                    disabled={
                      !userForm.is_new &&
                      userForm.username.toLowerCase() ===
                        String(currentUser?.username || '').toLowerCase()
                    }
                    onChange={(e) =>
                      setUserForm((prev) => ({
                        ...prev,
                        status: e.target.value,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100"
                  >
                    <option value="active">เปิดใช้งาน (active)</option>
                    <option value="inactive">ระงับการใช้งาน (inactive)</option>
                  </select>
                </div>
              </div>

              {/* กล่องเลือกผูกสาขา (1 User เลือกได้หลายสาขา) */}
              <div className="pt-1">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-semibold text-slate-800">
                    สาขาที่อนุญาตให้เข้าทำงาน{' '}
                    {userForm.role !== 'admin' && (
                      <span className="text-red-500">*</span>
                    )}
                  </label>

                  {userForm.role !== 'admin' && branches.length > 0 && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm((prev) => ({
                            ...prev,
                            branch_ids: branches
                              .filter((b) => b.status === 'active')
                              .map((b) => b.branch_id),
                          }))
                        }
                        className="text-emerald-700 font-semibold hover:underline"
                      >
                        เลือกทุกสาขา
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm((prev) => ({ ...prev, branch_ids: [] }))
                        }
                        className="text-slate-500 hover:underline"
                      >
                        ล้างที่เลือก
                      </button>
                    </div>
                  )}
                </div>

                {userForm.role === 'admin' ? (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900">
                    ตำแหน่ง <strong>Admin</strong>{' '}
                    สามารถเข้าดูและสลับทำงานได้ครบทุกสาขาโดยอัตโนมัติ
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {branches.map((br) => {
                      const checked = userForm.branch_ids.includes(
                        br.branch_id
                      );
                      return (
                        <button
                          key={br.branch_id}
                          type="button"
                          onClick={() =>
                            toggleUserBranchCheckbox(br.branch_id)
                          }
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left text-sm transition ${
                            checked
                              ? 'bg-emerald-50/70 text-emerald-950'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span className="font-mono text-xs text-slate-500">
                              {br.branch_id}
                            </span>
                            <span className="font-medium truncate">
                              {br.name}
                            </span>
                          </div>

                          {br.status === 'inactive' && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                              ปิดสาขาอยู่
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingUser}
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm disabled:opacity-60"
                >
                  {savingUser && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>บันทึกข้อมูลผู้ใช้</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
