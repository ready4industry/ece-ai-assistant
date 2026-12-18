'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth }  from '@/components/AuthProvider';
import { SYLLABUS } from '@/lib/syllabus-data';

interface TopicOption {
  topic_slug:    string;
  topic:         string;
  year:          number;
  complexity:    number;
  prerequisites: string[];
  co_po_mapping: string[];
}

interface SavedProbe {
  id:            string;
  topic_slug:    string;
  intent:        string;
  probe_text:    string;
  attempt_stage: number;
  is_active:     boolean;
  created_at:    string;
}

const INTENT_OPTIONS = [
  { id: 'any',                 label: 'Any Intent' },
  { id: 'concept_explanation', label: 'Concept Explanation' },
  { id: 'code_request',        label: 'Code Request' },
  { id: 'error_analysis',      label: 'Error Analysis' },
  { id: 'verilog_review',      label: 'Verilog Review' },
  { id: 'derivation',          label: 'Derivation' },
  { id: 'design_request',      label: 'Design Request' },
];

export function ProbeStudio() {
  const { user }                    = useAuth();
  const [topics,      setTopics]      = useState<TopicOption[]>(
    SYLLABUS.map(t => ({
      topic_slug:    t.topic_slug,
      topic:         t.topic,
      year:          t.year,
      complexity:    t.complexity,
      prerequisites: t.prerequisites,
      co_po_mapping: t.co_po_mapping ?? [],
    }))
  );
  const [topicSlug,   setTopicSlug]   = useState('');
  const [intent,      setIntent]      = useState('concept_explanation');
  const [stage,       setStage]       = useState<0|1|2>(0);
  const [probeText,   setProbeText]   = useState('');
  const [editingId,   setEditingId]   = useState<string | null>(null);
  const [savedProbes, setSavedProbes] = useState<SavedProbe[]>([]);
  const [generating,  setGenerating]  = useState(false);
  const [saving,      setSaving]      = useState(false);
  const [statusMsg,   setStatusMsg]   = useState('');
  const [error,       setError]       = useState('');

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const [sylRes, probeRes] = await Promise.all([
        fetch('/api/faculty/syllabus', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/faculty/probes',   { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (sylRes.ok) {
        const sylData = await sylRes.json();
        if (Array.isArray(sylData.topics) && sylData.topics.length > 0) {
          setTopics(sylData.topics.map((t: TopicOption) => ({
            topic_slug:    t.topic_slug,
            topic:         t.topic,
            year:          t.year,
            complexity:    t.complexity ?? 5,
            prerequisites: t.prerequisites ?? [],
            co_po_mapping: t.co_po_mapping ?? [],
          })));
        }
      }
      if (probeRes.ok) {
        const probeData = await probeRes.json();
        setSavedProbes(probeData.probes ?? []);
      }
    } catch {
      // Non-fatal
    }
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);

  const selectedTopic = topics.find(t => t.topic_slug === topicSlug);

  async function generateDraftWithAI() {
    if (!user || !topicSlug) return;
    setGenerating(true);
    setError('');
    setStatusMsg('');
    try {
      const token = await user.getIdToken();
      const res   = await fetch('/api/probe', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify({
          topic_slug: topicSlug,
          topic_name: selectedTopic?.topic ?? topicSlug,
          intent:     intent === 'any' ? 'concept_explanation' : intent,
          session_id: `faculty-probe-studio-${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? 'Failed'); return; }
      setProbeText(data.probe ?? '');
    } catch {
      setError('Network error');
    } finally {
      setGenerating(false);
    }
  }

  async function saveCustomProbe() {
    if (!user || !topicSlug || !probeText.trim()) return;
    setSaving(true);
    setError('');
    setStatusMsg('');
    try {
      const token  = await user.getIdToken();
      const method = editingId ? 'PATCH' : 'POST';
      const body   = editingId
        ? { id: editingId, intent, probe_text: probeText.trim(), attempt_stage: stage }
        : { topic_slug: topicSlug, intent, probe_text: probeText.trim(), attempt_stage: stage, is_active: true };

      const res  = await fetch('/api/faculty/probes', {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? 'Save failed'); return; }
      setStatusMsg(editingId ? 'Updated custom probe.' : 'Saved! Active students asking about this topic will now receive your probe.');
      setEditingId(null);
      setProbeText('');
      await loadData();
    } catch {
      setError('Network error saving probe');
    } finally {
      setSaving(false);
    }
  }

  async function toggleProbeActive(p: SavedProbe) {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch('/api/faculty/probes', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body:    JSON.stringify({ id: p.id, is_active: !p.is_active }),
    });
    if (res.ok) await loadData();
  }

  async function deleteProbe(id: string) {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch(`/api/faculty/probes?id=${encodeURIComponent(id)}`, {
      method:  'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) await loadData();
  }

  function startEditProbe(p: SavedProbe) {
    setEditingId(p.id);
    setTopicSlug(p.topic_slug);
    setIntent(p.intent);
    setStage((p.attempt_stage as 0|1|2) ?? 0);
    setProbeText(p.probe_text);
    setStatusMsg('');
    setError('');
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="text-base font-semibold text-on-surface">Probe Studio — Author &amp; Manage Socratic Probes</h2>
        <p className="text-sm text-on-surface-variant mt-0.5">
          Write your own Socratic questions or draft with AI, edit them to fit your class, and publish them live for students.
        </p>
      </div>

      <div className="bg-surface rounded-xl border border-outline-variant p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">Select Topic</label>
            <select
              value={topicSlug}
              onChange={e => setTopicSlug(e.target.value)}
              className="w-full rounded-lg border border-outline-variant bg-surface-container px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="">— choose a topic —</option>
              {[1, 2, 3, 4].map(y => (
                <optgroup key={y} label={`Year ${y}`}>
                  {topics.filter(t => t.year === y).map(t => (
                    <option key={t.topic_slug} value={t.topic_slug}>
                      {t.topic} (complexity {t.complexity}/10)
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">Attempt Stage</label>
            <select
              value={stage}
              onChange={e => setStage(Number(e.target.value) as 0|1|2)}
              className="w-full rounded-lg border border-outline-variant bg-surface-container px-3 py-2 text-sm"
            >
              <option value={0}>Initial Probe (#0)</option>
              <option value={1}>Follow-Up (#1)</option>
              <option value={2}>Repeat Check (#2)</option>
            </select>
          </div>
        </div>

        {/* Intent selector */}
        <div>
          <label className="text-xs font-medium text-on-surface-variant mb-1.5 block">Query Intent</label>
          <div className="flex flex-wrap gap-2">
            {INTENT_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setIntent(opt.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  intent === opt.id
                    ? 'bg-primary text-on-primary border-primary'
                    : 'border-outline-variant text-on-surface-variant hover:border-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {selectedTopic && (
          <div className="bg-surface-container-low rounded-lg p-3 text-xs text-on-surface-variant">
            <p><span className="font-medium">Prerequisites:</span> {selectedTopic.prerequisites.join(', ') || 'None'}</p>
            <p className="mt-1"><span className="font-medium">CO-PO:</span> {selectedTopic.co_po_mapping.join(', ') || 'Not mapped'}</p>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-medium text-on-surface-variant">
              {editingId ? 'Edit Teacher Probe' : 'Probe Question (Write your own or draft with AI)'}
            </label>
            <button
              type="button"
              onClick={generateDraftWithAI}
              disabled={!topicSlug || generating}
              className="text-xs font-medium text-primary hover:underline disabled:opacity-40"
            >
              {generating ? 'Drafting…' : '✨ Draft with AI'}
            </button>
          </div>
          <textarea
            rows={3}
            value={probeText}
            onChange={e => setProbeText(e.target.value)}
            placeholder="e.g. Tell me — what happens to the collector current if we remove the bypass capacitor across R_E?"
            className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={saveCustomProbe}
            disabled={!topicSlug || !probeText.trim() || saving}
            className="flex-1 py-2.5 bg-primary text-on-primary rounded-xl text-sm font-medium disabled:opacity-40 hover:bg-primary/90 transition-colors"
          >
            {saving ? 'Saving…' : editingId ? 'Update Saved Probe' : 'Save Probe for Live Students'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => { setEditingId(null); setProbeText(''); }}
              className="px-4 py-2.5 border border-outline-variant rounded-xl text-sm"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">{error}</div>
      )}
      {statusMsg && (
        <div className="bg-surface-container border border-primary/20 rounded-lg px-4 py-3 text-sm text-primary font-medium">{statusMsg}</div>
      )}

      {/* Teacher-authored probes library */}
      <div className="bg-surface rounded-xl border border-outline-variant p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-on-surface">Your Published Custom Probes ({savedProbes.length})</h3>
          <span className="text-xs text-on-surface-variant">Active probes override AI generation for matching topics</span>
        </div>
        {savedProbes.length === 0 ? (
          <p className="text-xs text-on-surface-variant py-4 text-center">
            No custom probes saved yet. Pick a topic above and save your first teacher-authored probe.
          </p>
        ) : (
          <div className="space-y-2.5">
            {savedProbes.map(p => (
              <div key={p.id} className="p-3.5 rounded-lg bg-surface-container-low border border-outline-variant flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="text-xs font-mono text-primary font-semibold">{p.topic_slug}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant">{p.intent}</span>
                    <span className="text-[11px] text-on-surface-variant">Stage #{p.attempt_stage}</span>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${p.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'}`}>
                      {p.is_active ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <p className="text-sm text-on-surface">{p.probe_text}</p>
                </div>
                <div className="flex items-center gap-2 text-xs shrink-0">
                  <button onClick={() => toggleProbeActive(p)} className="text-primary hover:underline">
                    {p.is_active ? 'Pause' : 'Activate'}
                  </button>
                  <button onClick={() => startEditProbe(p)} className="text-primary hover:underline">Edit</button>
                  <button onClick={() => navigator.clipboard.writeText(p.probe_text)} className="text-on-surface-variant hover:underline">Copy</button>
                  <button onClick={() => deleteProbe(p.id)} className="text-red-600 hover:underline">Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
