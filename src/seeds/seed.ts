import { DataSource } from 'typeorm';
import { seedCampaignClients } from './modules/campaign-clients.seed';
import { seedCampaigns } from './modules/campaign.seed';
import { seedClients } from './modules/client.seed';
import { seedContacts } from './modules/contact.seed';
import { seedInteractions } from './modules/interaction.seed';
import { seedSchedule } from './modules/schedule.seed';
import { seedShows } from './modules/show.seed';
import { seedTasks } from './modules/task.seed';

const tables = [
  'schedule_entry',
  'interaction',
  'campaign_client',
  'campaign',
  'task',
  'contact',
  'client',
  '"show"',
];

export async function runSeed(dataSource: DataSource) {
  await clearDatabase(dataSource);

  const shows = await seedShows(dataSource);

  const clients = await seedClients(dataSource);

  await seedContacts(dataSource, clients);

  const tasks = await seedTasks(dataSource, clients);

  const campaigns = await seedCampaigns(dataSource);

  const campaignClients = await seedCampaignClients(
    dataSource,
    campaigns,
    clients,
  );

  const interactions = await seedInteractions(
    dataSource,
    clients,
    tasks,
    shows,
    campaignClients,
  );

  await seedSchedule(dataSource, tasks, interactions, campaigns);

  console.log('✔ Seeds completados correctamente');
}

async function clearDatabase(dataSource: DataSource): Promise<void> {
  await dataSource.query(`
    TRUNCATE TABLE ${tables.join(', ')}
    RESTART IDENTITY CASCADE;
  `);

  console.log('🗑️ Base de datos limpiada');
}
