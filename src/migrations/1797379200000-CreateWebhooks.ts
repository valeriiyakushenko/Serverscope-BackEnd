import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWebhooks1797379200000 implements MigrationInterface {
  name = 'CreateWebhooks1797379200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "webhooks" ("id" SERIAL NOT NULL, "url" character varying NOT NULL, "secret" character varying NOT NULL, "events" text NOT NULL, "appid" integer, "server_id" integer, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "api_key_id" integer NOT NULL, CONSTRAINT "PK_9e8795cfc899ab7bdaa831e8527" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "webhooks" ADD CONSTRAINT "FK_44930ba364c0688d1e5627ff48e" FOREIGN KEY ("api_key_id") REFERENCES "api_keys"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "webhooks" DROP CONSTRAINT "FK_44930ba364c0688d1e5627ff48e"`,
    );
    await queryRunner.query(`DROP TABLE "webhooks"`);
  }
}
