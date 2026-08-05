import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Trash2, Edit, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { lettersApi } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import type { CallLetterData } from '@/types';

interface LettersListPageProps {
  status: 'draft' | 'generated';
  title: string;
}

export function LettersListPage({ status, title }: LettersListPageProps) {
  const [letters, setLetters] = useState<CallLetterData[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { loadLetterData } = useAppStore();

  useEffect(() => {
    lettersApi
      .getAll({ status, search })
      .then((res) => setLetters(res.data))
      .catch(() => setLetters([]))
      .finally(() => setLoading(false));
  }, [status, search]);

  const handleEdit = (letter: CallLetterData) => {
    loadLetterData(letter);
    navigate('/');
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this letter?')) return;
    await lettersApi.delete(id);
    setLetters((prev) => prev.filter((l) => l._id !== id));
  };

  return (
    <div className="p-6 h-full overflow-y-auto">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-semibold">{title}</h2>
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search candidate..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : letters.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No {status} letters found</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {letters.map((letter) => (
            <Card key={letter._id} className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <p className="font-semibold">{letter.candidateName || 'Unnamed'}</p>
                    <p className="text-sm text-muted-foreground">{letter.applicationNumber}</p>
                  </div>
                  <span className="text-xs bg-muted px-2 py-1 rounded">{letter.status}</span>
                </div>
                <p className="text-sm mb-3">{letter.position}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => handleEdit(letter)}>
                    <Edit className="h-3 w-3 mr-1" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => letter._id && handleDelete(letter._id)}>
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
