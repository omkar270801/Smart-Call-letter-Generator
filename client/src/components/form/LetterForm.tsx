import { useCallback, useEffect, useState } from 'react';
import { Plus, Edit2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RichTextEditor } from './RichTextEditor';
import { useAppStore } from '@/store/useAppStore';
import {
  SELECTION_PROCESS_OPTIONS,
  REQUIRED_DOCUMENTS,
  CLAUSE_TOGGLES,
  PARAGRAPH_TEMPLATES,
} from '@/data/template';
import { getEffectiveClauses } from '@/lib/utils';
import type { CallLetterData } from '@/types';

interface LetterFormProps {
  onSave?: () => void;
}

export function LetterForm({ onSave }: LetterFormProps) {
  const { letterData, setLetterData } = useAppStore();
  const [editingPara, setEditingPara] = useState<string | null>(null);
  const [customDoc, setCustomDoc] = useState('');

  const updateField = useCallback(
    (field: keyof CallLetterData, value: unknown) => {
      setLetterData({ [field]: value });
    },
    [setLetterData]
  );

  useEffect(() => {
    const updates: Partial<CallLetterData> = {};
    if (letterData.isGovernmentEmployee) {
      updates.clauseToggles = { ...letterData.clauseToggles, nocRequired: true };
    }
    if (letterData.hasDistanceEducation) {
      updates.clauseToggles = {
        ...(updates.clauseToggles || letterData.clauseToggles),
        distanceEducationClause: true,
      };
    }
    if (letterData.hasCGPA) {
      updates.clauseToggles = {
        ...(updates.clauseToggles || letterData.clauseToggles),
        cgpaConversionClause: true,
      };
    }
    if (Object.keys(updates).length > 0) {
      setLetterData(updates);
    }
  }, [letterData.isGovernmentEmployee, letterData.hasDistanceEducation, letterData.hasCGPA]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setLetterData({ photoPreview: reader.result as string });
    };
    reader.readAsDataURL(file);
  };

  const toggleSelection = (option: string) => {
    const current = letterData.selectionProcess;
    const updated = current.includes(option)
      ? current.filter((s) => s !== option)
      : [...current, option];
    updateField('selectionProcess', updated);
  };

  const toggleDocument = (doc: string) => {
    const current = letterData.requiredDocuments;
    const updated = current.includes(doc) ? current.filter((d) => d !== doc) : [...current, doc];
    updateField('requiredDocuments', updated);
  };

  const addCustomDocument = () => {
    if (!customDoc.trim()) return;
    updateField('customDocuments', [...letterData.customDocuments, customDoc.trim()]);
    setCustomDoc('');
  };

  const toggleClause = (id: string, enabled: boolean) => {
    updateField('clauseToggles', { ...letterData.clauseToggles, [id]: enabled });
  };

  const effectiveClauses = getEffectiveClauses(letterData);
  const editingTemplate = PARAGRAPH_TEMPLATES.find((p) => p.id === editingPara);

  return (
    <div className="space-y-4 pb-8">
      <Tabs defaultValue="basic" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="basic">Basic</TabsTrigger>
          <TabsTrigger value="process">Process</TabsTrigger>
          <TabsTrigger value="clauses">Clauses</TabsTrigger>
          <TabsTrigger value="paragraphs">Paragraphs</TabsTrigger>
        </TabsList>

        <TabsContent value="basic" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Basic Details</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {[
                ['applicationNumber', 'Application Number'],
                ['candidateName', 'Candidate Name'],
                ['position', 'Position'],
                ['advertisementNumber', 'Advertisement Number'],
                ['advertisementDate', 'Advertisement Date'],
                ['invitationDate', 'Invitation Date'],
                ['invitationDay', 'Invitation Day (e.g. Saturday)'],
                ['reportingTime', 'Reporting Time'],
                ['venue', 'Venue'],
                ['reportingLocation', 'Reporting Location'],
                ['officerName', 'Officer Name'],
                ['officerDesignation', 'Officer Designation'],
                ['email', 'Email'],
                ['mobileNumber', 'Mobile Number'],
                ['attendanceDeadline', 'Attendance Deadline'],
              ].map(([key, label]) => (
                <div key={key} className="space-y-1.5">
                  <Label htmlFor={key}>{label}</Label>
                  <Input
                    id={key}
                    value={letterData[key as keyof CallLetterData] as string}
                    onChange={(e) => updateField(key as keyof CallLetterData, e.target.value)}
                  />
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Candidate Profile</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                <Label>Candidate Type</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={letterData.candidateType === 'fresher' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => updateField('candidateType', 'fresher')}
                  >
                    Fresher
                  </Button>
                  <Button
                    type="button"
                    variant={letterData.candidateType === 'experienced' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => updateField('candidateType', 'experienced')}
                  >
                    Experienced
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <Label>Government Employee</Label>
                  <Switch
                    checked={letterData.isGovernmentEmployee}
                    onCheckedChange={(v) => updateField('isGovernmentEmployee', v)}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <Label>Distance Education</Label>
                  <Switch
                    checked={letterData.hasDistanceEducation}
                    onCheckedChange={(v) => updateField('hasDistanceEducation', v)}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <Label>CGPA Grading</Label>
                  <Switch
                    checked={letterData.hasCGPA}
                    onCheckedChange={(v) => updateField('hasCGPA', v)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Photo Upload</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-4">
                <label className="cursor-pointer">
                  <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
                  <Button type="button" variant="outline" asChild>
                    <span>
                      <Upload className="h-4 w-4 mr-2" />
                      Upload Passport Photo
                    </span>
                  </Button>
                </label>
                {letterData.photoPreview && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setLetterData({ photoPreview: undefined, photoUrl: undefined })}
                  >
                    <X className="h-4 w-4" /> Remove
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-2">35mm x 45mm passport-size photograph</p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="process" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Selection Process</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {SELECTION_PROCESS_OPTIONS.map((option) => (
                <div key={option} className="flex items-center space-x-2">
                  <Checkbox
                    id={`sel-${option}`}
                    checked={letterData.selectionProcess.includes(option)}
                    onCheckedChange={() => toggleSelection(option)}
                  />
                  <Label htmlFor={`sel-${option}`} className="font-normal cursor-pointer">
                    {option}
                  </Label>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Required Documents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {REQUIRED_DOCUMENTS.map((doc) => (
                  <div key={doc} className="flex items-center space-x-2">
                    <Checkbox
                      id={`doc-${doc}`}
                      checked={letterData.requiredDocuments.includes(doc)}
                      onCheckedChange={() => toggleDocument(doc)}
                    />
                    <Label htmlFor={`doc-${doc}`} className="font-normal cursor-pointer">
                      {doc}
                    </Label>
                  </div>
                ))}
                {(letterData.customDocuments || []).map((doc) => (
                  <div key={doc} className="flex items-center space-x-2">
                    <Checkbox checked disabled />
                    <Label className="font-normal">{doc} (custom)</Label>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Add custom document..."
                  value={customDoc}
                  onChange={(e) => setCustomDoc(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addCustomDocument()}
                />
                <Button type="button" variant="outline" onClick={addCustomDocument}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="clauses" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Toggle Clauses</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {CLAUSE_TOGGLES.map((clause) => (
                <div key={clause.id} className="flex items-center justify-between rounded-lg border p-3">
                  <Label htmlFor={clause.id}>{clause.label}</Label>
                  <Switch
                    id={clause.id}
                    checked={effectiveClauses[clause.id] ?? clause.defaultEnabled}
                    onCheckedChange={(v) => toggleClause(clause.id, v)}
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="paragraphs" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Editable Paragraphs</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {PARAGRAPH_TEMPLATES.filter((p) => p.editable).map((para, idx) => (
                <div
                  key={para.id}
                  className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/50"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">Paragraph {idx + 2}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {(letterData.paragraphOverrides[para.id] || para.defaultContent).replace(/<[^>]+>/g, '').slice(0, 80)}...
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditingPara(para.id)}>
                    <Edit2 className="h-3 w-3 mr-1" /> Edit
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {onSave && (
        <Button onClick={onSave} className="w-full">
          Save Draft
        </Button>
      )}

      <Dialog open={!!editingPara} onOpenChange={() => setEditingPara(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Paragraph</DialogTitle>
          </DialogHeader>
          {editingPara && editingTemplate && (
            <RichTextEditor
              content={letterData.paragraphOverrides[editingPara] || editingTemplate.defaultContent}
              onChange={(html) =>
                setLetterData({
                  paragraphOverrides: { ...letterData.paragraphOverrides, [editingPara]: html },
                })
              }
              onRestore={() => {
                const overrides = { ...letterData.paragraphOverrides };
                delete overrides[editingPara];
                setLetterData({ paragraphOverrides: overrides });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
