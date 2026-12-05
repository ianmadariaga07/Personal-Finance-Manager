import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

@Entity('contacts')
export class Contact {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 60 })
  alias: string;

  @Column({ type: 'varchar', length: 100 })
  beneficiaryName: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  accountNumber: string | null;

  @Column({ type: 'varchar', length: 18, nullable: true })
  clabe: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => User, (user) => user.contacts, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;
}
