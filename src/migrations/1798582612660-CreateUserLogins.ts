import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserLogins1798582612660 implements MigrationInterface {
  name = 'CreateUserLogins1798582612660';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "user_logins" ("provider" character varying NOT NULL, "provider_id" character varying NOT NULL, "user_id" integer NOT NULL, "label" character varying NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_c99ea4dfc3c8d470013c59e74c7" UNIQUE ("user_id", "provider"), CONSTRAINT "PK_0ecd6125f0c02592ffae623923c" PRIMARY KEY ("provider", "provider_id"), CONSTRAINT "FK_b0133215faede166e3c8772e0d2" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_tokens" ADD "email" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user_tokens" DROP COLUMN "email"`);
    await queryRunner.query(`DROP TABLE "user_logins"`);
  }
}
