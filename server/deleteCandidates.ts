import { prisma } from './src/lib/prisma';

const applicationNumbers = [
  'IIMM-ASO-MGR-IT-00001',
  'IIMM-ASO-MGR-IT-00006',
  'IIMM-ASO-MGR-IT-00007',
  'IIMM-ASO-MGR-IT-00008',
  'IIMM-ASO-MGR-IT-00009',
  'IIMM-ASO-MGR-IT-00014',
  'IIMM-ASO-MGR-IT-00016',
  'IIMM-ASO-MGR-IT-00023',
  'IIMM-ASO-MGR-IT-00025',
  'IIMM-ASO-MGR-IT-00028',
  'IIMM-ASO-MGR-IT-00030',
  'IIMM-ASO-MGR-IT-00036',
  'IIMM-ASO-MGR-IT-00037',
  'IIMM-ASO-MGR-IT-00041',
  'IIMM-ASO-MGR-IT-00042',
  'IIMM-ASO-MGR-IT-00045',
  'IIMM-ASO-MGR-IT-00046',
  'IIMM-ASO-MGR-IT-00047',
  'IIMM-ASO-MGR-IT-00048',
  'IIMM-ASO-MGR-IT-00050',
  'IIMM-ASO-MGR-IT-00052',
  'IIMM-ASO-MGR-IT-00055',
  'IIMM-ASO-MGR-IT-00057',
];

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    const letters = await tx.callLetter.deleteMany({
      where: { applicationNumber: { in: applicationNumbers } },
    });

    const candidates = await tx.candidate.deleteMany({
      where: {
        applicationNumber: {
          in: applicationNumbers,
        },
      },
    });

    return { candidates: candidates.count, letters: letters.count };
  });

  console.log(`Deleted ${result.candidates} candidates and ${result.letters} call letter(s).`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
