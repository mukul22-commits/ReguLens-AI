import React, { useEffect, useState } from 'react';
import { Upload, ShieldCheck, Download, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api.ts';
import type { EvidenceItem } from '../types/grc.ts';

export const EvidenceVaultView: React.FC = () => {
  const [items, setItems] = useState<EvidenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [classification, setClassification] = useState<'restricted' | 'confidential' | 'internal'>('restricted');
  const [legalHold, setLegalHold] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  async function loadEvidence() {
    try {
      setLoading(true);
      const res = await apiRequest<{ evidence: EvidenceItem[] }>('/evidence');
      setItems(res.evidence);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load evidence vault');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEvidence();
  }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title);
      formData.append('description', description);
      formData.append('access_classification', classification);
      formData.append('legal_hold', legalHold ? 'true' : 'false');

      const res = await apiRequest<{ sha256_hash: string }>('/evidence', {
        method: 'POST',
        body: formData,
      });
      setNotice(`Evidence stored in private content-addressed vault (SHA-256: ${res.sha256_hash}).`);
      setShowUpload(false);
      setTitle('');
      setDescription('');
      setFile(null);
      await loadEvidence();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evidence upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleVerify(id: string) {
    setError(null);
    setNotice(null);
    setVerifyingId(id);
    try {
      const res = await apiRequest<{
        integrity_status: string;
        expected_sha256: string;
        recomputed_sha256: string | null;
      }>(`/evidence/${id}/verify`, { method: 'POST' });
      if (res.integrity_status === 'verified') {
        setNotice(`Integrity verified: recomputed SHA-256 matches recorded digest (${res.expected_sha256.slice(0, 16)}…).`);
      } else {
        setError(`Integrity check failed (${res.integrity_status}). Expected ${res.expected_sha256}, got ${res.recomputed_sha256 || 'missing'}.`);
      }
      await loadEvidence();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDownload(item: EvidenceItem) {
    setError(null);
    try {
      await downloadAuthenticatedFile(`/evidence/${item.id}/download`, item.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Cryptographic Evidence Vault
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Private content-addressed storage outside public web roots with authenticated streaming and on-demand SHA-256 verification.
          </p>
        </div>
        <button
          onClick={() => setShowUpload(!showUpload)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload Evidence</span>
        </button>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {showUpload && (
        <form onSubmit={handleUpload} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">Intake Evidence Artifact</h2>
            <button type="button" onClick={() => setShowUpload(false)} className="text-xs text-slate-500">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Artifact Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Q4 Penetration Test Attestation"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Access Classification</label>
              <select
                value={classification}
                onChange={(e) => setClassification(e.target.value as typeof classification)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="restricted">Restricted</option>
                <option value="confidential">Confidential</option>
                <option value="internal">Internal</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <input
              type="file"
              required
              accept=".pdf,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.log"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={legalHold}
                onChange={(e) => setLegalHold(e.target.checked)}
              />
              <span>Place under Legal Hold</span>
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading}
              className="px-4 py-2 bg-[#0F766E] text-white text-xs font-medium rounded-md disabled:opacity-50"
            >
              {uploading ? 'Computing SHA-256 & Storing...' : 'Store in Private Vault'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-slate-500">Loading cryptographic vault...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No evidence artifacts uploaded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Evidence Artifact</th>
                  <th className="py-3 px-4">SHA-256 Digest & Size</th>
                  <th className="py-3 px-4">Classification</th>
                  <th className="py-3 px-4">Integrity</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900">{item.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{item.description || item.filename}</p>
                      <p className="text-xs text-slate-400 mt-1">
                        {item.filename} · Uploaded by {item.uploader_name || 'System'} · {item.created_at.slice(0, 10)}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-mono text-xs text-slate-800 break-all max-w-xs">{item.sha256_hash}</p>
                      <p className="font-mono text-xs text-slate-500 tabular-nums mt-1">
                        {(item.size_bytes / 1024).toFixed(2)} KB · {item.mime_type}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 capitalize whitespace-nowrap">
                      {item.access_classification}
                      {item.legal_hold === 1 && (
                        <span className="block text-amber-700 font-medium mt-0.5">Legal Hold Active</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        {item.integrity_status === 'verified' ? (
                          <>
                            <ShieldCheck className="w-4 h-4 text-emerald-700" />
                            <span className="text-emerald-700">Verified</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-4 h-4 text-red-700" />
                            <span className="text-red-700 capitalize">{item.integrity_status}</span>
                          </>
                        )}
                      </div>
                      {item.last_verified_at && (
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-1">
                          {item.last_verified_at.slice(0, 19)}Z
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => handleVerify(item.id)}
                          disabled={verifyingId === item.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${verifyingId === item.id ? 'animate-spin' : ''}`} />
                          <span>Verify Hash</span>
                        </button>
                        <button
                          onClick={() => handleDownload(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F766E] border border-teal-700/30 rounded-md hover:bg-teal-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
