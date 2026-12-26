import { firmSignatureHtml, personName, ROLE_LABELS, type Session } from '@legarec/contracts';

/** As the API gives it (`renderSignature` of `@legarec/documents`): the same drawing, with the firm of the demo. */
export const signatureOf = ({ firstName, lastName, role, email, extension }: Session): string =>
  firmSignatureHtml({
    name: personName(firstName, lastName),
    jobTitle: ROLE_LABELS[role],
    phone: '01 87 88 02 98',
    phoneHref: '+33187880298',
    extension: extension ?? undefined,
    email,
    address: '42 rue Monge, 75005 Paris',
  });
