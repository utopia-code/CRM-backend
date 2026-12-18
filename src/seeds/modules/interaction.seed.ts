import { faker } from '@faker-js/faker';
import { DataSource } from 'typeorm';

import { CampaignClient } from 'src/campaigns/entities/campaign-client.entity';
import { Show } from 'src/catalog/entities/show.entity';
import { Client } from 'src/client/entities/client.entity';
import { Interaction } from 'src/interactions/entities/interaction.entity';
import { CampaignResult } from 'src/interactions/enums/campaign-result';
import { InteractionCategory } from 'src/interactions/enums/interaction-category.enum';
import { InteractionType } from 'src/interactions/enums/interaction-type.enum';
import { ProposalStatus } from 'src/interactions/enums/proposal-status.enum';
import { Task } from 'src/tasks/entities/task.entity';

export async function seedInteractions(
  dataSource: DataSource,
  clients: Client[],
  tasks: Task[],
  shows: Show[],
  campaignClients: CampaignClient[] = [],
  amount = 120,
): Promise<Interaction[]> {
  const repo = dataSource.getRepository(Interaction);

  if (!clients.length) {
    console.log('✔ 0 interacciones: no hay clientes');
    return [];
  }

  const interactions: Interaction[] = [];

  const subjects = [
    'Primera llamada',
    'Envío de presupuesto',
    'Reunión presencial',
    'Seguimiento comercial',
    'Presentación de espectáculos',
    'Negociación económica',
    'Confirmación de contratación',
    'Llamada de seguimiento',
    'Consulta sobre disponibilidad',
  ];

  const notes = [
    'Muy interesados.',
    'Llamar la próxima semana.',
    'Esperando decisión del pleno.',
    'Enviar catálogo actualizado.',
    'Solicitan propuesta económica.',
    'Posible contratación.',
  ];

  // --------------------------------------------------
  // 1. General interacions
  // --------------------------------------------------

  const generalCategories = Object.values(InteractionCategory).filter(
    (category) => category !== InteractionCategory.CAMPAIGN,
  );

  for (let i = 0; i < amount; i++) {
    const client = faker.helpers.arrayElement(clients);

    const clientTasks = tasks.filter((task) => task.client?.id === client.id);

    const task =
      clientTasks.length > 0
        ? (faker.helpers.maybe(() => faker.helpers.arrayElement(clientTasks), {
            probability: 0.35,
          }) ?? null)
        : null;

    const interaction = repo.create({
      category: faker.helpers.arrayElement(generalCategories),
      type: faker.helpers.arrayElement(Object.values(InteractionType)),
      subject: faker.helpers.arrayElement(subjects),
      notes: faker.helpers.arrayElement(notes),

      duration: faker.number.int({
        min: 5,
        max: 120,
      }),

      amount:
        faker.helpers.maybe(
          () =>
            faker.number.float({
              min: 500,
              max: 6000,
              fractionDigits: 2,
            }),
          { probability: 0.7 },
        ) ?? null,

      proposalStatus: faker.helpers.arrayElement(Object.values(ProposalStatus)),

      client,
      task,
      campaignClient: null,

      show:
        faker.helpers.maybe(() => faker.helpers.arrayElement(shows), {
          probability: 0.5,
        }) ?? null,
    });

    interactions.push(await repo.save(interaction));
  }

  // --------------------------------------------------
  // 2. Campaign interactions
  // --------------------------------------------------

  for (const campaignClient of campaignClients) {
    const contacted = faker.datatype.boolean({
      probability: 0.65,
    });

    if (!contacted) continue;

    const amount = faker.number.int({
      min: 1,
      max: 3,
    });

    for (let i = 0; i < amount; i++) {
      const interaction = repo.create({
        category: InteractionCategory.CAMPAIGN,

        type: faker.helpers.arrayElement(Object.values(InteractionType)),

        subject: faker.helpers.arrayElement(subjects),
        notes: faker.helpers.arrayElement(notes),

        duration: faker.number.int({
          min: 5,
          max: 90,
        }),

        campaignResult: faker.helpers.arrayElement([
          CampaignResult.POSITIVE,
          CampaignResult.PENDING,
          CampaignResult.NEGATIVE,
        ]),

        client: campaignClient.client,
        campaignClient,

        task: null,

        show:
          faker.helpers.maybe(() => faker.helpers.arrayElement(shows), {
            probability: 0.3,
          }) ?? null,
      });

      interactions.push(await repo.save(interaction));
    }
  }

  console.log(
    `✔ ${interactions.length} interacciones (${amount} generales + campaña)`,
  );

  return interactions;
}
