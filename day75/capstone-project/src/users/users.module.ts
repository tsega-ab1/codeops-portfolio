import { Module } from "@nestjs/common";
import { PrismaUserRepository, USER_REPOSITORY } from "./users.repository.js";
import { UsersService } from "./users.service.js";

@Module({
  providers: [
    UsersService,
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
  ],
  exports: [UsersService],
})
export class UsersModule {}
