import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserFavorites1798417476000 implements MigrationInterface {
  name = 'CreateUserFavorites1798417476000';

  // server_id has no foreign key: the servers table belongs to the collector
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "user_favorites" ("user_id" integer NOT NULL, "server_id" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ebe8c9201bdf0c7e5150a93ff22" PRIMARY KEY ("user_id", "server_id"), CONSTRAINT "FK_5238ce0a21cc77dc16c8efe3d36" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_favorites"`);
  }
}
