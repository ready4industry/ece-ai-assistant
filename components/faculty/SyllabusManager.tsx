'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { SYLLABUS } from '@/lib/syllabus-data';

interface TopicRow {
  slug:          string;
  topic:         string;
  year:          number;
  semester:      number;
  subject:       string;
  description:   string;
  prerequisites: string[];
  keywords:      string[];
  complexity:    number;
  co_po:         string[];
}

interface TopicFormState {
  topic:         string;
  subject_label: string;
  year:          number;
  semester:      number;
  complexity:    number;
  description:   string;
  keywords:      string;
  prerequisites: string;
  co_po_mapping: string;
}

const EMPTY_FORM: TopicFormState = {
  topic: '',
  subject_label: '',
  year: 1,
  semester: 1,
  complexity: 5,
  description: '',
  keywords: '',
  prerequisites: '',
  co_po_mapping: '',
};

function splitCsv(val: string): string[] {
  return val.split(',').map(s => s.trim()).filter(Boolean);
}

export function SyllabusManager() {
  const { user } = useAuth();
  const [dbTopics,   setDbTopics]   = useState<TopicRow[]>([]);
  const [fromDb,     setFromDb]     = useState(false);
  const [loading,    setLoading]    = useState(true);
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [search,     setSearch]     = useState('');
  const [seeding,    setSeeding]    = useState(false);
  const [statusMsg,  setStatusMsg]  = useState<string | null>(null);

  const [showForm,   setShowForm]   = useState(false);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [form,       setForm]       = useState<TopicFormState>(EMPTY_FORM);
  const [saving,     setSaving]     = useState(false);

  const loadSyllabus = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res   = await fetch('/api/faculty/syllabus', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const rows = (data.topics ?? []) as Array<{
          topic_slug: string; topic: string; year: number; semester: number;
          subject_label: string; description?: string; prerequisites?: string[];
          keywords?: string[]; complexity?: number; co_po_mapping?: string[];
        }>;
        if (rows.length > 0) {
          setFromDb(true);
          setDbTopics(rows.map(r => ({
            slug:          r.topic_slug,
            topic:         r.topic,
            year:          r.year,
            semester:      r.semester,
            subject:       r.subject_label,
            description:   r.description ?? '',
            prerequisites: r.prerequisites ?? [],
            keywords:      r.keywords ?? [],
            complexity:    r.complexity ?? 5,
            co_po:         r.co_po_mapping ?? [],
          })));
          setLoading(false);
          return;
        }
      }
    } catch {
      // Fall back to static preview below
    }
    setFromDb(false);
    setDbTopics(SYLLABUS.map(t => ({
      slug:          t.topic_slug,
      topic:         t.topic,
      year:          t.year,
      semester:      t.semester,
      subject:       t.subject_label,
      description:   t.description,
      prerequisites: t.prerequisites,
      keywords:      t.keywords,
      complexity:    t.complexity,
      co_po:         t.co_po_mapping ?? [],
    })));
    setLoading(false);
  }, [user]);

  useEffect(() => { loadSyllabus(); }, [loadSyllabus]);

  async function handleSeedAll() {
    if (!user) return;
    setSeeding(true);
    setStatusMsg(null);
    try {
      const token = await user.getIdToken();
      const res   = await fetch('/api/admin/seed-syllabus', {
        method:  'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error ?? 'Seeding failed.');
      } else {
        setStatusMsg(`Synced ${data.success}/${data.total} default topics (${data.skipped} already present, ${data.failed} failed).`);
        await loadSyllabus();
      }
    } catch {
      setStatusMsg('Seeding failed — check Gemini API key and database connection.');
    } finally {
      setSeeding(false);
    }
  }

  function openNewForm() {
    setEditingSlug(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setStatusMsg(null);
  }

  function openEditForm(t: TopicRow) {
    setEditingSlug(t.slug);
    setForm({
      topic:         t.topic,
      subject_label: t.subject,
      year:          t.year,
      semester:      t.semester,
      complexity:    t.complexity,
      description:   t.description,
      keywords:      t.keywords.join(', '),
      prerequisites: t.prerequisites.join(', '),
      co_po_mapping: t.co_po.join(', '),
    });
    setShowForm(true);
    setStatusMsg(null);
  }

  async function handleSaveTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !form.topic.trim() || !form.subject_label.trim()) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const token   = await user.getIdToken();
      const method  = editingSlug ? 'PATCH' : 'POST';
      const payload = {
        ...(editingSlug ? { topic_slug: editingSlug } : {}),
        topic:         form.topic.trim(),
        subject_label: form.subject_label.trim(),
        year:          Number(form.year),
        semester:      Number(form.semester),
        complexity:    Number(form.complexity),
        description:   form.description.trim(),
        keywords:      splitCsv(form.keywords),
        prerequisites: splitCsv(form.prerequisites),
        co_po_mapping: splitCsv(form.co_po_mapping),
      };
      const res = await fetch('/api/faculty/syllabus', {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error ?? 'Failed to save topic.');
      } else {
        setStatusMsg(`${editingSlug ? 'Updated' : 'Added'} "${data.topic.topic}"${data.embedded ? ' with vector embedding.' : '.'}`);
        setShowForm(false);
        setEditingSlug(null);
        await loadSyllabus();
      }
    } catch {
      setStatusMsg('Network error saving topic.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTopic(slug: string, name: string) {
    if (!user) return;
    setStatusMsg(null);
    try {
      const token = await user.getIdToken();
      const res   = await fetch(`/api/faculty/syllabus?topic_slug=${encodeURIComponent(slug)}`, {
        method:  'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setStatusMsg(`Removed "${name}" from syllabus.`);
        await loadSyllabus();
      } else {
        const data = await res.json();
        setStatusMsg(data.error ?? 'Failed to delete topic.');
      }
    } catch {
      setStatusMsg('Network error deleting topic.');
    }
  }

  const topics = dbTopics
    .filter(t => !yearFilter || t.year === yearFilter)
    .filter(t =>
      !search ||
      t.topic.toLowerCase().includes(search.toLowerCase()) ||
      t.subject.toLowerCase().includes(search.toLowerCase())
    );

  const COMPLEXITY_COLORS: Record<number, string> = {
    1: 'bg-green-100 text-green-700', 2: 'bg-green-100 text-green-700',
    3: 'bg-blue-100 text-blue-700',   4: 'bg-blue-100 text-blue-700',
    5: 'bg-yellow-100 text-yellow-700', 6: 'bg-yellow-100 text-yellow-700',
    7: 'bg-orange-100 text-orange-700', 8: 'bg-orange-100 text-orange-700',
    9: 'bg-red-100 text-red-700',    10: 'bg-red-100 text-red-700',
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-on-surface">Syllabus Manager — {dbTopics.length} Topics</h2>
            <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${fromDb ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-800'}`}>
              {fromDb ? 'Live Curriculum DB' : 'Default Preview (Not Seeded)'}
            </span>
          </div>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Add, edit, or remove topics directly from your faculty login—changes take effect immediately for student AI routing.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={openNewForm}
            className="px-4 py-2 bg-secondary-container text-on-secondary-container rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            + Add Topic
          </button>
          <button
            onClick={handleSeedAll}
            disabled={seeding}
            className="px-4 py-2 bg-primary text-on-primary rounded-lg text-sm font-medium disabled:opacity-40 hover:bg-primary/90 transition-colors"
          >
            {seeding ? 'Seeding embeddings…' : 'Sync Default Topics'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="bg-surface-container border border-primary/20 rounded-lg px-4 py-2.5 text-sm text-on-surface">{statusMsg}</div>
      )}

      {/* Create / Edit Topic Form */}
      {showForm && (
        <form onSubmit={handleSaveTopic} className="bg-surface rounded-xl border border-primary/25 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-primary">
              {editingSlug ? `Edit Topic (${editingSlug})` : 'Add New Syllabus Topic'}
            </h3>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-on-surface-variant hover:underline">Cancel</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-on-surface-variant block mb-1">Topic Title *</label>
              <input required type="text" value={form.topic} onChange={e => setForm(f => ({ ...f, topic: e.target.value }))}
                placeholder="e.g. MOSFET Small-Signal Model"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-xs font-medium text-on-surface-variant block mb-1">Subject Name *</label>
              <input required type="text" value={form.subject_label} onChange={e => setForm(f => ({ ...f, subject_label: e.target.value }))}
                placeholder="e.g. Analog Electronics"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-medium text-on-surface-variant block mb-1">Year</label>
                <select value={form.year} onChange={e => setForm(f => ({ ...f, year: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2 py-2 text-sm">
                  {[1,2,3,4].map(y => <option key={y} value={y}>Y{y}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-on-surface-variant block mb-1">Sem</label>
                <select value={form.semester} onChange={e => setForm(f => ({ ...f, semester: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2 py-2 text-sm">
                  {[1,2,3,4,5,6,7,8].map(s => <option key={s} value={s}>S{s}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-on-surface-variant block mb-1">Level</label>
                <input type="number" min={1} max={10} value={form.complexity}
                  onChange={e => setForm(f => ({ ...f, complexity: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2 py-2 text-sm" />
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-on-surface-variant block mb-1">Description</label>
            <input type="text" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Brief summary of concepts covered"
              className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-on-surface-variant block mb-1">Keywords (comma-separated)</label>
              <input type="text" value={form.keywords} onChange={e => setForm(f => ({ ...f, keywords: e.target.value }))}
                placeholder="mosfet, gm, small signal, hybrid pi"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-xs font-medium text-on-surface-variant block mb-1">Prerequisites (slugs, comma-separated)</label>
              <input type="text" value={form.prerequisites} onChange={e => setForm(f => ({ ...f, prerequisites: e.target.value }))}
                placeholder="pn_junction_diode, bjt_dc_biasing"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-xs font-medium text-on-surface-variant block mb-1">CO-PO Mapping (comma-separated)</label>
              <input type="text" value={form.co_po_mapping} onChange={e => setForm(f => ({ ...f, co_po_mapping: e.target.value }))}
                placeholder="CO2-PO1, CO3-PO3"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border border-outline-variant text-sm">Cancel</button>
            <button type="submit" disabled={saving} className="px-5 py-2 bg-primary text-on-primary rounded-lg text-sm font-medium disabled:opacity-40">
              {saving ? 'Saving…' : editingSlug ? 'Save Changes' : 'Save Topic'}
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search topics…"
          className="flex-1 min-w-48 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <div className="flex gap-1">
          <button
            onClick={() => setYearFilter(null)}
            className={`px-3 py-2 rounded-lg text-sm border transition-colors ${!yearFilter ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant hover:bg-surface-container'}`}
          >
            All
          </button>
          {[1, 2, 3, 4].map(y => (
            <button
              key={y}
              onClick={() => setYearFilter(yearFilter === y ? null : y)}
              className={`px-3 py-2 rounded-lg text-sm border transition-colors ${yearFilter === y ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant hover:bg-surface-container'}`}
            >
              Y{y}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-on-surface-variant">{loading ? 'Loading curriculum…' : `${topics.length} topics`}</p>

      {/* Table */}
      <div className="bg-surface rounded-xl border border-outline-variant overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface-container-low border-b border-outline-variant">
                <th className="text-left px-4 py-3 text-xs font-semibold text-on-surface-variant">Topic</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-on-surface-variant">Subject</th>
                <th className="text-center px-4 py-3 text-xs font-semibold text-on-surface-variant">Year</th>
                <th className="text-center px-4 py-3 text-xs font-semibold text-on-surface-variant">Complexity</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-on-surface-variant">CO-PO</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-on-surface-variant">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {topics.map(t => (
                <tr key={t.slug} className="hover:bg-surface-container-low transition-colors">
                  <td className="px-4 py-3">
                    <p className="font-medium text-on-surface">{t.topic}</p>
                    <p className="text-xs text-on-surface-variant font-mono">{t.slug}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-on-surface-variant">{t.subject}</td>
                  <td className="px-4 py-3 text-center">
                    <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-xs font-medium inline-flex items-center justify-center">
                      {t.year}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${COMPLEXITY_COLORS[t.complexity] ?? ''}`}>
                      {t.complexity}/10
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {t.co_po.map(cp => (
                        <span key={cp} className="text-xs px-1.5 py-0.5 bg-surface-container rounded text-on-surface-variant">
                          {cp}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                    {fromDb ? (
                      <>
                        <button onClick={() => openEditForm(t)} className="text-xs font-medium text-primary hover:underline">
                          Edit
                        </button>
                        <button onClick={() => handleDeleteTopic(t.slug, t.topic)} className="text-xs font-medium text-red-600 hover:underline">
                          Delete
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-on-surface-variant" title="Click Sync Default Topics first to edit or delete">
                        Sync to edit
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
